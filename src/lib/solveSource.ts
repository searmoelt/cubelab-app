import { analyzeCfopSolve, CFOP_ANALYSIS_VERSION } from "@/lib/cfopAnalyzer";
import { decodeSharedSolve } from "@/lib/shareSolve";
import type { SolveRecord } from "@/types/solve";

export const SOLVES_STORAGE_KEY = "rubiks_ai_coach_solves_v1";

/** Accepted shape of a share-link hash (same as copied /share#z... links). */
export const SHARE_HASH_RE = /^#[zr][A-Za-z0-9_-]{8,}$/;

/** Validates the solve inside the link and analyzes it with the current analyzer. Null when invalid. */
export async function prepareSharedSolve(hash: string): Promise<SolveRecord | null> {
  const decoded = await decodeSharedSolve(hash);
  if (!decoded) return null;
  try {
    const cfop = await analyzeCfopSolve(decoded.scramble, decoded.moves, decoded.durationMs);
    if (cfop) return { ...decoded, cfop, cfopVersion: CFOP_ANALYSIS_VERSION };
  } catch {
    // The solve is still usable even if the analysis fails.
  }
  return decoded;
}

export interface SolveSource {
  /** JSON array parsed by the coach pages (same format as localStorage), or null. */
  raw: string | null;
  /** true: the data comes from the shared solve in the URL; the user's own records were never touched. */
  shared: boolean;
}

/**
 * Solve source for the coach pages. When the URL holds a valid share hash it returns only that solve
 * (the user's own records are neither read nor written); otherwise it returns the records in localStorage.
 */
export async function readSolveSource(): Promise<SolveSource> {
  const hash = typeof window === "undefined" ? "" : window.location.hash;
  if (SHARE_HASH_RE.test(hash)) {
    const solve = await prepareSharedSolve(hash);
    if (solve) return { raw: JSON.stringify([solve]), shared: true };
  }
  return { raw: await upgradeStaleRecords(localStorage.getItem(SOLVES_STORAGE_KEY)), shared: false };
}

/**
 * Re-analyzes records saved by an older analyzer version, in memory only (the Timer page persists the upgrade),
 * so the coach pages never see outdated analysis fields such as legacy Cross color names.
 */
async function upgradeStaleRecords(raw: string | null): Promise<string | null> {
  if (!raw) return raw;
  try {
    const list = JSON.parse(raw) as SolveRecord[];
    if (!Array.isArray(list)) return raw;
    let changed = false;
    const upgraded: SolveRecord[] = [];
    for (const s of list) {
      if (!s || s.cfopVersion === CFOP_ANALYSIS_VERSION || !s.moves?.length) { upgraded.push(s); continue; }
      try {
        const cfop = await analyzeCfopSolve(s.scramble, s.moves, s.durationMs);
        if (cfop) { upgraded.push({ ...s, cfop, cfopVersion: CFOP_ANALYSIS_VERSION }); changed = true; continue; }
      } catch {
        // Keep the old record when the analysis fails.
      }
      upgraded.push(s);
    }
    return changed ? JSON.stringify(upgraded) : raw;
  } catch {
    return raw;
  }
}
