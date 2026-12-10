/** Pure helpers for automatic F2L analysis. No DOM, React or cubing.js. */
export interface SlotHistory {
  slotId: string;
  solvedAtSteps: readonly boolean[]; // Step 0 = state after scramble
}

export interface StableSlotCompletion {
  slotId: string;
  completionStep: number;
  atCross: boolean;
}

/**
 * A slot is 'completed' when it first becomes continuously solved through
 * the chosen F2L ending.  An X-Cross is instead defined ONLY at crossStep.
 * Later temporary breakage must never erase the historical X-Cross event.
 */
export interface StableSlotOptions {
  /**
   * The slot was solved at step prevRunEnd and solved again at step nextRunStart. If this returns true, in between there is
   * only a temporary disturbance caused while another slot was being inserted, and the old placement is kept.
   */
  isTemporaryGap?: (slotId: string, prevRunEnd: number, nextRunStart: number) => boolean;
  /** Whether Cross is intact at each step. When given, the placement is the first step where the slot is solved while Cross is intact. */
  crossIntactAtSteps?: readonly boolean[];
}

export function stableSlotCompletions(
  histories: readonly SlotHistory[], crossStep: number, f2lEndStep: number,
  options: StableSlotOptions = {},
): StableSlotCompletion[] {
  if (!Number.isInteger(crossStep) || !Number.isInteger(f2lEndStep) || crossStep < 0 || f2lEndStep < crossStep) {
    throw new Error("Invalid Cross/F2L boundary.");
  }
  return histories.map(({ slotId, solvedAtSteps }) => {
    if (f2lEndStep >= solvedAtSteps.length || !solvedAtSteps[f2lEndStep]) {
      throw new Error(`Slot ${slotId} is not solved at the end of F2L.`);
    }
    let completionStep = f2lEndStep;
    while (completionStep > crossStep && solvedAtSteps[completionStep - 1]) completionStep--;
    const { isTemporaryGap, crossIntactAtSteps } = options;
    if (isTemporaryGap) {
      // If the disturbance before it was only temporary, the real placement is the earlier solved moment.
      while (completionStep > crossStep) {
        let j = completionStep - 1;
        while (j >= crossStep && !solvedAtSteps[j]) j--;
        if (j < crossStep || !isTemporaryGap(slotId, j, completionStep)) break;
        completionStep = j;
        while (completionStep > crossStep && solvedAtSteps[completionStep - 1]) completionStep--;
      }
    }
    if (crossIntactAtSteps) {
      while (completionStep < f2lEndStep && !(solvedAtSteps[completionStep] && crossIntactAtSteps[completionStep])) completionStep++;
    }
    return { slotId, completionStep, atCross: Boolean(solvedAtSteps[crossStep]) };
  }).sort((a, b) => a.completionStep - b.completionStep || a.slotId.localeCompare(b.slotId));
}

const ROTATION = /^(?:x|y|z)(?:2|')?$/;
export const isRotationMove = (move: string): boolean => ROTATION.test(move.trim());
export function countHtm(moves: readonly { move: string; isRotation?: boolean }[]): number {
  return moves.reduce((n, m) => n + (isRotationMove(m.move) || m.isRotation ? 0 : 1), 0);
}

/** Move-segment boundaries are steps AFTER moves, 0 <= start < end <= moves.length. */
export function validSegment(start: number, end: number, moveCount: number): boolean {
  return Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end <= moveCount && start < end;
}

export function percentileMedian(values: readonly number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

export function classifyIsolation(
  slotStates: ReadonlyArray<readonly boolean[]>,
  targetSlotIndex: number, startStep: number, endStep: number,
): "isolated" | "interleaved" {
  // If another unsolved slot becomes solved even briefly in the interval,
  // the causal attribution of the sequence to the target is ambiguous.
  for (let s = 0; s < slotStates.length; s++) {
    if (s === targetSlotIndex || slotStates[s][startStep]) continue;
    for (let i = startStep + 1; i <= endStep; i++) {
      if (slotStates[s][i]) return "interleaved";
    }
  }
  return "isolated";
}
