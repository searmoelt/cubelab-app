import { Alg } from "cubing/alg";
import type { KPattern, KPuzzle } from "cubing/kpuzzle";
import type { Face } from "@/lib/cubeSlots";
import { libraryCandidates } from "@/lib/f2lAlgLibrary";
import { simplifyAdjacent } from "@/lib/f2lEfficiencyUtils";

/**
 * Library cases cover situations where the target pieces are in "standard" positions. In real solves the pieces
 * often sit in another slot (or the wrong place), so no library algorithm fits directly.
 * Here a short PREPARATION sequence (at most MAX_PREFIX moves) + a library algorithm is searched: if after the preparation the target
 * corner/edge land in the starting position of a library case, that case's algorithm becomes a candidate.
 * Matching only looks at the position + orientation of the two target pieces; the caller does the final verification (Cross + slots).
 */

export const MAX_PREFIX = 3;
const LIB_MAX_HTM = 12;

interface SlotPieces { corner: number; edge: number }
interface IndexedAlg { moves: string[]; htm: number; caseName: string }

const FACES: Face[] = ["U", "D", "L", "R", "F", "B"];
const OPP: Record<string, string> = { U: "D", D: "U", L: "R", R: "L", F: "B", B: "F" };
const TURNS = FACES.flatMap((f) => [f, `${f}'`, `${f}2`]);

function pieceKey(state: KPattern, slot: SlotPieces): string {
  const c = state.patternData.CORNERS, e = state.patternData.EDGES;
  const cp = c.pieces.indexOf(slot.corner), ep = e.pieces.indexOf(slot.edge);
  return `${cp}.${c.orientation[cp]}.${ep}.${e.orientation[ep]}`;
}
function fullKey(state: KPattern): string {
  const d = state.patternData;
  return `${d.CORNERS.pieces.join("")}${d.CORNERS.orientation.join("")}|${d.EDGES.pieces.join(",")}|${d.EDGES.orientation.join("")}`;
}

const indexCache = new Map<string, Map<string, IndexedAlg[]>>();

/** Indexes the library algorithms by the key "where the target pieces must be at the start" (once per cross + slot). */
function libraryIndex(kpuzzle: KPuzzle, crossFace: Face, sides: readonly Face[], slot: SlotPieces): Map<string, IndexedAlg[]> {
  const cacheKey = `${crossFace}|${[...sides].sort().join("")}`;
  const hit = indexCache.get(cacheKey);
  if (hit) return hit;
  const solved = kpuzzle.defaultPattern();
  const index = new Map<string, IndexedAlg[]>();
  for (const c of libraryCandidates(crossFace, sides, LIB_MAX_HTM)) {
    let start: KPattern;
    try { start = solved.applyAlg(Alg.fromString(c.moves.join(" ")).invert()); } catch { continue; }
    const key = pieceKey(start, slot);
    const list = index.get(key) ?? [];
    list.push({ moves: c.moves, htm: c.moves.length, caseName: c.caseName });
    index.set(key, list);
  }
  for (const list of index.values()) list.sort((a, b) => a.htm - b.htm);
  indexCache.set(cacheKey, index);
  return index;
}

export interface ExtendedCandidate { moves: string[]; caseName: string; prefixLength: number }

/**
 * Generates preparation + library candidates SHORTER than `htmLimit` (htm < htmLimit), starting from `beginning`.
 * `accept` verifies every candidate on the real state (Cross, target, protected slots). Preparation length is searched in increasing order and
 * once a candidate is found, only those within +1 of the best total length are tried (keeps the search short).
 */
export function extendedCandidates(
  kpuzzle: KPuzzle, beginning: KPattern, crossFace: Face, sides: readonly Face[], slot: SlotPieces,
  htmLimit: number, accept: (moves: string[]) => boolean, maxResults = 8,
): ExtendedCandidate[] {
  const index = libraryIndex(kpuzzle, crossFace, sides, slot);
  const results: ExtendedCandidate[] = [];
  const seen = new Set<string>();
  const visited = new Set<string>([fullKey(beginning)]);
  let layer: { state: KPattern; prefix: string[] }[] = [{ state: beginning, prefix: [] }];
  let best = Infinity;

  for (let depth = 0; depth <= MAX_PREFIX && layer.length; depth++) {
    for (const { state, prefix } of layer) {
      const algs = index.get(pieceKey(state, slot));
      if (!algs) continue;
      for (const alg of algs) {
        const total = depth + alg.htm;
        if (total >= htmLimit || total > best + 1) break; // algs are sorted by HTM
        const moves = simplifyAdjacent([...prefix, ...alg.moves]);
        const key = moves.join(" ");
        if (!moves.length || seen.has(key) || moves.length >= htmLimit) continue;
        seen.add(key);
        if (!accept(moves)) continue;
        best = Math.min(best, moves.length);
        results.push({ moves, caseName: alg.caseName, prefixLength: depth });
      }
    }
    if (depth === MAX_PREFIX || best <= depth + 3) break;
    const next: { state: KPattern; prefix: string[] }[] = [];
    for (const { state, prefix } of layer) {
      const last = prefix.at(-1)?.[0];
      const prev = prefix.at(-2)?.[0];
      for (const turn of TURNS) {
        const face = turn[0];
        if (face === last) continue;
        if (last && OPP[face] === last && prev === face) continue; // pointless repeats such as U D U
        if (last && OPP[last] === face && face < last) continue; // a single order for opposite faces
        const s = state.applyMove(turn);
        const k = fullKey(s);
        if (visited.has(k)) continue;
        visited.add(k);
        next.push({ state: s, prefix: [...prefix, turn] });
      }
    }
    layer = next;
  }
  return results.sort((a, b) => a.moves.length - b.moves.length || a.prefixLength - b.prefixLength).slice(0, maxResults);
}
