import { buildPairCards } from "@/lib/f2lCase";
import type { PairCard } from "@/lib/f2lCase";
import type { LabResult } from "@/lib/f2lEfficiency";
import { selectRecentAnalyzedSolves } from "@/lib/solveHistory";
import type { SolveRecord } from "@/types/solve";

/**
 * Auto F2L's new engine: inspects every F2L pair of the recent solves with the F2L Lab engine (1282-algorithm library +
 * generated candidates), finds shorter paths verified on the cube state and ranks the most valuable opportunities.
 * Even a single solve can produce suggestions; as the number of solves grows, repeated cases affect the ranking.
 */

/** Pairs shorter than this many moves have no room for improvement (the shortest Lab library algorithm is 3 moves). */
export const MIN_PAIR_HTM = 5;
export const TOP_OPPORTUNITY_COUNT = 5;

export interface Opportunity {
  key: string;
  solve: SolveRecord;
  card: PairCard;
  /** The Lab's verified candidates (shortest first). Always at least 1. */
  result: LabResult;
  currentHtm: number;
  bestHtm: number;
  savedMoves: number;
  /** Known library case name of the best candidate (e.g. "F2L 31"); null if none. */
  caseName: string | null;
  /** How many opportunities the same case (ignoring the setup suffix) appeared in (1 if it has no name). */
  frequency: number;
  score: number;
}

/**
 * Ranking score: moves saved x repeat multiplier + rotation bonus + time-spent bonus.
 *  - repeat: each additional sighting of the same case raises the gain by 25% (fixing a learned habit is worth more)
 *  - rotation: +1 if a rotation was made during the pair (rotations cost time)
 *  - time: +0.2 for every second spent on the pair
 */
export function opportunityScore(savedMoves: number, frequency: number, hasRotation: boolean, elapsedMs: number): number {
  const repeat = 1 + 0.25 * Math.max(0, frequency - 1);
  return Number((savedMoves * repeat + (hasRotation ? 1 : 0) + (Math.max(0, elapsedMs) / 1000) * 0.2).toFixed(3));
}

type Raw = Omit<Opportunity, "frequency" | "score">;

/** Key for grouping the same case: "F2L 3 + setup" and "F2L 3" are the same case. Candidates without a name stand alone. */
export function caseGroupKey(item: Pick<Raw, "caseName" | "key">): string {
  return item.caseName ? item.caseName.replace(/ \+ setup$/, "") : `#${item.key}`;
}

/** Pure: computes repeat counts and scores, sorts from the highest score (on ties, the one saving more moves comes first). */
export function rankOpportunities(items: readonly Raw[]): Opportunity[] {
  const counts = new Map<string, number>();
  for (const item of items) counts.set(caseGroupKey(item), (counts.get(caseGroupKey(item)) ?? 0) + 1);
  return items
    .map((item) => {
      const frequency = counts.get(caseGroupKey(item)) ?? 1;
      return { ...item, frequency, score: opportunityScore(item.savedMoves, frequency, item.card.hasRotation, item.card.elapsedMs) };
    })
    .sort((a, b) => b.score - a.score || b.savedMoves - a.savedMoves || b.solve.createdAt - a.solve.createdAt);
}

export type OpportunityGroup = Opportunity & { similar: Opportunity[] };

/**
 * Groups the ranked opportunities by case: only the highest-scoring example of each case is promoted, the other
 * sightings of the same case stay in `similar`. This way the top 5 are not all the same case. Order is preserved.
 */
export function groupTopOpportunities(ranked: readonly Opportunity[], count: number): OpportunityGroup[] {
  const groups = new Map<string, OpportunityGroup>();
  for (const item of ranked) {
    const key = caseGroupKey(item);
    const group = groups.get(key);
    if (group) group.similar.push(item);
    else groups.set(key, { ...item, similar: [] });
  }
  return [...groups.values()].slice(0, count);
}

/* ---------- Cache: so the same solve is not rescanned on every visit ---------- */

/** Bumped when the engine or candidate generation changes; the old cache is invalidated automatically. */
export const OPPORTUNITY_ENGINE_VERSION = 2;
const CACHE_STORAGE_KEY = "cubelab_f2l_opportunities_v1";
const CACHE_MAX_SOLVES = 60;

export type StorageLike = Pick<Storage, "getItem" | "setItem">;
type CachedItem = Omit<Raw, "solve" | "key">;
interface CacheEntry { sig: string; at: number; items: CachedItem[] }

const solveSignature = (s: SolveRecord) => `${OPPORTUNITY_ENGINE_VERSION}|${s.id}|${s.moves.length}|${s.moves.at(-1)?.timestampMs ?? 0}|${s.cfop?.cross?.endMs ?? 0}`;

function browserStorage(): StorageLike | null {
  try { return typeof localStorage === "undefined" ? null : localStorage; } catch { return null; }
}
function readCache(storage: StorageLike | null): Record<string, CacheEntry> {
  if (!storage) return {};
  try {
    const parsed: unknown = JSON.parse(storage.getItem(CACHE_STORAGE_KEY) ?? "{}");
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? (parsed as Record<string, CacheEntry>) : {};
  } catch { return {}; }
}
function writeCache(storage: StorageLike | null, cache: Record<string, CacheEntry>) {
  if (!storage) return;
  const newest = Object.entries(cache).sort((a, b) => b[1].at - a[1].at).slice(0, CACHE_MAX_SOLVES);
  try { storage.setItem(CACHE_STORAGE_KEY, JSON.stringify(Object.fromEntries(newest))); } catch { /* quota full: continue without the cache */ }
}

export interface FindOptions {
  limit: number;
  onProgress?: (done: number, total: number) => void;
  isCancelled?: () => boolean;
  /** For tests; if omitted, the browser's localStorage (or no cache if unavailable). `null` disables the cache. */
  storage?: StorageLike | null;
}

/**
 * Scans all pairs of the last `limit` solves; returns all opportunities (sorted). The UI shows the first TOP_OPPORTUNITY_COUNT.
 * Scan results are written to the cache; solves that have not changed are not reanalyzed on the next visit.
 */
export async function findF2lOpportunities(solves: readonly SolveRecord[], options: FindOptions): Promise<Opportunity[]> {
  const storage = options.storage === undefined ? browserStorage() : options.storage;
  const cache = readCache(storage);
  const recent = selectRecentAnalyzedSolves(solves, options.limit).filter((s) => s.penalty !== "DNF");
  const found: Raw[] = [];
  const pending: { solve: SolveRecord; cards: PairCard[] }[] = [];
  for (const solve of recent) {
    const hit = cache[solve.id];
    if (hit && hit.sig === solveSignature(solve) && Array.isArray(hit.items)) {
      for (const item of hit.items) found.push({ ...item, solve, key: `${solve.id}-${item.card.key}` });
      continue;
    }
    const cards = (await buildPairCards(solve)).filter((card) => !card.disabledReason && card.htm >= MIN_PAIR_HTM);
    pending.push({ solve, cards });
  }
  const total = pending.reduce((n, p) => n + p.cards.length, 0);
  const { inspectF2lSegment } = await import("@/lib/f2lEfficiency");
  let done = 0;
  for (const { solve, cards } of pending) {
    const mine: Raw[] = [];
    let failed = false;
    for (const card of cards) {
      if (options.isCancelled?.()) return [];
      try {
        const result = await inspectF2lSegment(solve, card.startStep, card.endStep, card.slotId);
        const best = result.ok ? result.candidates[0] : undefined;
        if (result.ok && best) {
          mine.push({
            key: `${solve.id}-${card.key}`, solve, card, result,
            currentHtm: result.selected.htm, bestHtm: best.htm, savedMoves: best.savingHtm, caseName: best.caseName ?? null,
          });
        }
      } catch { failed = true; /* If a single pair cannot be analyzed the others continue; an incomplete result is not written to the cache. */ }
      options.onProgress?.(++done, total);
      // Yield to the browser after every pair so the UI does not freeze.
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    found.push(...mine);
    if (!failed) {
      cache[solve.id] = {
        sig: solveSignature(solve), at: Date.now(),
        items: mine.map(({ card, result, currentHtm, bestHtm, savedMoves, caseName }) => ({ card, result, currentHtm, bestHtm, savedMoves, caseName })),
      };
      writeCache(storage, cache);
    }
  }
  return rankOpportunities(found);
}
