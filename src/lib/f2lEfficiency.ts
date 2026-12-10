import { cube3x3x3 } from "cubing/puzzles";
import { Alg } from "cubing/alg";
import type { KPattern, KPuzzle } from "cubing/kpuzzle";
import type { SolveRecord } from "@/types/solve";
import { countHTM, safeStepRange, simplifyAdjacent } from "@/lib/f2lEfficiencyUtils";
import { getFaceConfigs, normalizeOrientation, isCrossSolved, isSlotSolved } from "@/lib/cubeSlots";
import type { Face } from "@/lib/cubeSlots";
import { OPPOSITE_FACE } from "@/lib/cubeSlots";
import { libraryCandidates } from "@/lib/f2lAlgLibrary";
import { extendedCandidates } from "@/lib/f2lExtendedSearch";

/**
 * Standalone F2L Efficiency Lab. Does not trust the saved CFOP pairing/insertion segments.
 * It checks the move range MANUALLY selected by a user and the target slot.
 * Alternatives are always applied to the same starting KPattern; algorithms that do not preserve Cross + target slot +
 * the other slots solved at the start are never suggested.
 * The alternatives here are not expert reconstructions; they are algorithmic candidates.
 */

const COLORS: Record<string, Face> = {
  White: "U", Yellow: "D", Green: "F", Blue: "B", Red: "R", Orange: "L",
};

export interface SlotInfo { id: string; corner: number; edge: number; sides: [Face, Face]; }
export interface LabSetup { crossColor: string; slots: SlotInfo[]; recommendedStartStep: number; recommendedEndStep: number; movesCount: number; }
export interface Candidate {
  /** Case name of a candidate from the library (e.g. "F2L 12"); absent for candidates produced from triggers. */
  caseName?: string;
  algorithm: string;
  htm: number;
  savingHtm: number;
  moves: string[];
  solvedOtherSlots: number;
}
export interface LabResult {
  ok: boolean;
  note: string;
  targetSlot: string;
  selected: { startStep: number; endStep: number; htm: number; moveSequence: string; elapsedMs: number };
  crossWasSolved: boolean;
  targetWasUnsolved: boolean;
  targetSolvedAtEnd: boolean;
  protectedSlots: string[];
  candidates: Candidate[];
  generatedCount: number;
  validCount: number;
  mode: "partial-goal";
}

/** Adapts the shared slot map to this module's exported SlotInfo shape (LF / FR / RB / LB ids). */
function slotData(kpuzzle: KPuzzle, face: Face) {
  const cfg = getFaceConfigs(kpuzzle)[face];
  const slots: SlotInfo[] = cfg.slots.map((s) => ({ id: s.slotId, corner: s.corner, edge: s.edge, sides: s.sideFaces }));
  return { ll: cfg.llFace, crossEdges: cfg.crossEdges, slots };
}

function slotSolved(s: KPattern, slot: SlotInfo): boolean {
  return isSlotSolved(s, slot);
}
function crossSolved(s: KPattern, edges: number[]): boolean {
  return isCrossSolved(s, { crossEdges: edges });
}
function validateCandidate(s: KPattern, moves: string[], crossEdges: number[], target: SlotInfo, protectedSlots: SlotInfo[]): boolean {
  try {
    // Wide/slice moves can shift the centers; the comparison is done with the centers at home.
    const outcome = normalizeOrientation(s.applyAlg(Alg.fromString(moves.join(" "))));
    return crossSolved(outcome, crossEdges) && slotSolved(outcome, target) && protectedSlots.every((p) => slotSolved(outcome, p));
  } catch { return false; }
}

function faceTurn(face: Face, mod: string) { return `${face}${mod}`; }
function makeCandidatePool(llFace: Face, slot: SlotInfo, actual: string[]): string[][] {
  const pool = new Map<string, string[]>();
  const add = (seq: string[]) => {
    const simple = simplifyAdjacent(seq);
    const key = simple.join(" ");
    if (simple.length && !pool.has(key)) pool.set(key, simple);
  };
  add(simplifyAdjacent(actual));
  const u = [llFace, `${llFace}'`, `${llFace}2`];
  const au = [[], [llFace], [`${llFace}'`], [`${llFace}2`]];
  const triggers: string[][] = [];
  for (const side of slot.sides) {
    for (const sign of ["", "'"]) {
      const first = faceTurn(side, sign);
      const last = faceTurn(side, sign ? "" : "'");
      for (const turn of u) triggers.push([first, turn, last]);
    }
  }
  for (const offset of au) {
    for (const t of triggers) {
      add([...offset, ...t]);
      for (const t2 of triggers) add([...offset, ...t, ...t2]);
    }
  }
  // Allow U-turn alternatives to go between two triggers.
  for (const t of triggers) for (const t2 of triggers) for (const turn of u) add([...t, turn, ...t2]);
  return [...pool.values()];
}

function buildStates(kpuzzle: KPuzzle, record: SolveRecord): KPattern[] {
  let p = kpuzzle.defaultPattern().applyAlg(Alg.fromString(record.scramble));
  const states: KPattern[] = [normalizeOrientation(p, true)];
  for (const rec of record.moves) {
    p = p.applyMove(rec.move);
    states.push(normalizeOrientation(p, true));
  }
  return states;
}

export async function prepareEfficiencyLab(record: SolveRecord): Promise<LabSetup> {
  const crossColor = record.cfop?.crossColor;
  if (!crossColor || !COLORS[crossColor]) throw new Error("This solve has no recorded Cross color. Pick a solve that has a CFOP analysis first.");
  const kpuzzle = await cube3x3x3.kpuzzle();
  const cfg = slotData(kpuzzle, COLORS[crossColor]);
  const moves = record.moves;
  const crossEnd = record.cfop?.cross?.endMs ?? 0;
  const firstStep = Math.max(0, moves.findIndex((m) => m.timestampMs >= crossEnd) + 1);
  const suggested = record.cfop?.f2lPairs?.find((p) => !p.isXCross && p.insertion);
  const suggestedAt = suggested?.insertion?.endMs ?? (crossEnd + 1200);
  let end = moves.findIndex((m) => m.timestampMs >= suggestedAt) + 1;
  if (end <= firstStep) end = Math.min(moves.length, firstStep + 8);
  return { crossColor, slots: cfg.slots, recommendedStartStep: firstStep, recommendedEndStep: end, movesCount: moves.length };
}

export async function inspectF2lSegment(record: SolveRecord, startStep: number, endStep: number, slotId: string): Promise<LabResult> {
  if (!safeStepRange(startStep, endStep, record.moves.length)) throw new Error("Invalid move range.");
  const color = record.cfop?.crossColor;
  if (!color || !COLORS[color]) throw new Error("The Cross color is unknown; F2L case analysis is not possible for this solve.");
  const kpuzzle = await cube3x3x3.kpuzzle();
  const cfg = slotData(kpuzzle, COLORS[color]);
  const slot = cfg.slots.find((s) => s.id === slotId);
  if (!slot) throw new Error(`Unknown F2L slot: ${slotId}`);
  const allStates = buildStates(kpuzzle, record);
  const beginning = allStates[startStep];
  const ending = allStates[endStep];
  const selectedMoves = record.moves.slice(startStep, endStep);
  const original = selectedMoves.map((m) => m.move);
  const originalHtm = countHTM(original);
  const selected = {
    startStep, endStep, htm: originalHtm, moveSequence: original.join(" "),
    elapsedMs: Math.max(0, (record.moves[endStep - 1]?.timestampMs ?? 0) - (record.moves[startStep - 1]?.timestampMs ?? 0)),
  };
  const crossWasSolved = crossSolved(beginning, cfg.crossEdges);
  const targetWasUnsolved = !slotSolved(beginning, slot);
  const targetSolvedAtEnd = slotSolved(ending, slot);
  const protectedSlots = cfg.slots.filter((s) => s.id !== slotId && slotSolved(beginning, s));
  const format = (ok: boolean, note: string, candidates: Candidate[] = [], generatedCount = 0, validCount = 0): LabResult => ({
    ok, note, targetSlot: slot.id, selected, crossWasSolved, targetWasUnsolved, targetSolvedAtEnd,
    protectedSlots: protectedSlots.map((s) => s.id), candidates, generatedCount, validCount, mode: "partial-goal",
  });
  if (!crossWasSolved) return format(false, "Cross is not solved at the START of the selected range. Move the start to after Cross finishes.");
  if (!targetWasUnsolved) return format(false, "The selected slot is already solved at the start of the range. Pick another slot or an earlier start.");
  if (!crossSolved(ending, cfg.crossEdges) || !targetSolvedAtEnd || !protectedSlots.every((s) => slotSolved(ending, s))) {
    return format(false, "At the end of the range, Cross, the target slot or the previously solved slots are not preserved. Select up to the real insertion move.");
  }
  const pool = makeCandidatePool(cfg.ll, slot, original);
  const known = new Set(pool.map((p) => p.join(" ")));
  const library = libraryCandidates(OPPOSITE_FACE[cfg.ll], slot.sides, originalHtm - 1).filter((c) => !known.has(c.moves.join(" ")));
  const libraryNames = new Map(library.map((c) => [c.moves.join(" "), c.caseName]));
  for (const c of library) pool.push(c.moves);
  const candidates: Candidate[] = [];
  let validCount = 0;
  for (const alg of pool) {
    const htm = countHTM(alg);
    if (htm >= originalHtm) continue;
    if (!validateCandidate(beginning, alg, cfg.crossEdges, slot, protectedSlots)) continue;
    validCount++;
    const final = normalizeOrientation(beginning.applyAlg(Alg.fromString(alg.join(" "))));
    candidates.push({
      algorithm: alg.join(" "), moves: alg, htm, savingHtm: originalHtm - htm, caseName: libraryNames.get(alg.join(" ")),
      solvedOtherSlots: cfg.slots.filter((s) => s.id !== slotId && slotSolved(final, s)).length,
    });
  }
  // When the pieces sit in another slot or the wrong place there is no direct case: a short setup + library algorithm is searched.
  const haveKey = new Set(candidates.map((c) => c.algorithm));
  const extended = extendedCandidates(
    kpuzzle, beginning, OPPOSITE_FACE[cfg.ll], slot.sides, slot, originalHtm,
    (alg) => validateCandidate(beginning, alg, cfg.crossEdges, slot, protectedSlots),
  );
  for (const e of extended) {
    const text = e.moves.join(" ");
    if (haveKey.has(text) || countHTM(e.moves) >= originalHtm) continue;
    haveKey.add(text); validCount++;
    const final = normalizeOrientation(beginning.applyAlg(Alg.fromString(text)));
    candidates.push({
      algorithm: text, moves: e.moves, htm: countHTM(e.moves), savingHtm: originalHtm - countHTM(e.moves),
      caseName: e.prefixLength > 0 ? `${e.caseName} + setup` : e.caseName,
      solvedOtherSlots: cfg.slots.filter((x) => x.id !== slotId && slotSolved(final, x)).length,
    });
  }
  // With the same move count, named library algorithms (learned cases) come first.
  candidates.sort((a, b) => a.htm - b.htm || Number(Boolean(b.caseName)) - Number(Boolean(a.caseName)) || b.solvedOtherSlots - a.solvedOtherSlots);
  return format(true, candidates.length
    ? "Shorter candidates were found and verified on the same starting cube state. These are alternatives that preserve Cross + the selected F2L targets, not the whole cube state. Named ones are known F2L algorithms (41 basic + advanced case library)."
    : "The selected range is valid. No shorter verified alternative was found in this limited candidate pool; this does not mean the solve is optimal.", candidates.slice(0, 6), pool.length, validCount);
}
