import type { SolveRecord } from "@/types/solve";

/**
 * Returns the newest `limit` saved solves that have a CFOP analysis (newest first).
 * The Timer page prepends a new solve to the START of the array, so ordering never relies on array position;
 * it uses `createdAt` instead, so with more than 100 solves the newest records are picked, not the oldest.
 */
export function selectRecentAnalyzedSolves(raw: unknown, limit: number): SolveRecord[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is SolveRecord => !!x && typeof x === "object" && Array.isArray(x.moves) && !!x.cfop)
    .map((solve, index) => ({ solve, index }))
    // When createdAt is equal or missing, record order is kept (the array is already written newest first).
    .sort((a, b) => (Number(b.solve.createdAt) || 0) - (Number(a.solve.createdAt) || 0) || a.index - b.index)
    .slice(0, Math.max(0, limit))
    .map(({ solve }) => solve);
}
