/** Pure (React-free) helpers for the live opponent cube. */

export type LiveReconcile =
  | { kind: "append"; next: string[]; fresh: string[] }
  | { kind: "reset"; next: string[] }
  | { kind: "gap" }
  | { kind: "none" };

/**
 * Appends a { from, moves } chunk from the server to the opponent move list we hold.
 * - append: new moves were added (fresh = only the new ones; the overlapping part is skipped)
 * - gap:    moves are missing in between, the full list must be requested from the server (live_sync)
 * - reset:  the list from the start (from=0) contradicts what we hold, replace the list with it
 * - none:   no new information (repeated chunk)
 */
export function reconcileLive(have: readonly string[], from: number, moves: readonly string[]): LiveReconcile {
  if (!Number.isSafeInteger(from) || from < 0 || moves.length === 0) return { kind: "none" };
  if (from > have.length) return { kind: "gap" };
  const overlap = have.length - from;
  const overlapMatches = moves.slice(0, overlap).every((m, i) => m === have[from + i]);
  if (!overlapMatches) return from === 0 ? { kind: "reset", next: [...moves] } : { kind: "gap" };
  if (moves.length <= overlap) return { kind: "none" };
  const fresh = moves.slice(overlap);
  return { kind: "append", next: [...have, ...fresh], fresh };
}

export interface BattleReplayInput {
  moves: string[];
  timestampsMs: number[] | null;
}
export interface ReplayTimeline {
  moves: string[];
  times: number[];
  /** htmAt[i] = number of non-rotation moves in the first i moves (i = 0..moves.length) */
  htmAt: number[];
}

const ROTATION = /^[xyz]/;

/** Returns the timeline if the move times are valid (same count as the moves, not negative/decreasing), otherwise null. */
export function validReplayTimeline(replay: BattleReplayInput | null | undefined): ReplayTimeline | null {
  if (!replay || !Array.isArray(replay.moves) || replay.moves.length === 0) return null;
  const { moves, timestampsMs } = replay;
  if (!moves.every((m) => typeof m === "string")) return null;
  if (!Array.isArray(timestampsMs) || timestampsMs.length !== moves.length) return null;
  for (let i = 0; i < timestampsMs.length; i++) {
    const t = timestampsMs[i];
    if (!Number.isFinite(t) || t < 0 || (i > 0 && t < timestampsMs[i - 1])) return null;
  }
  const htmAt = [0];
  for (const m of moves) htmAt.push(htmAt[htmAt.length - 1] + (ROTATION.test(m) ? 0 : 1));
  return { moves: [...moves], times: [...timestampsMs], htmAt };
}

/** Number of moves made up to time t (inclusive). times is ascending; binary search. */
export function stepAtTime(times: readonly number[], t: number): number {
  let lo = 0;
  let hi = times.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (times[mid] <= t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}
