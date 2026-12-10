import { cube3x3x3 } from "cubing/puzzles";
import { Alg } from "cubing/alg";
import type { KPattern, KPuzzle } from "cubing/kpuzzle";
import type { SolveRecord } from "@/types/solve";
import { getFaceConfigs, isCrossSolved, isSlotSolved, normalizeOrientation } from "@/lib/cubeSlots";
import type { Face, FaceConfig, SlotDefinition } from "@/lib/cubeSlots";
import { composeRotations, invert, mapMoves } from "@/lib/f2lFrame";

/**
 * Shared, pure helpers for showing and practicing F2L cases (start state + target slot) on the cube.
 * Does not touch the analysis engines (f2lEfficiency / autoF2lCoach / cfopAnalyzer); it only ties their output
 * to the real cube frame.
 *
 * There are two frames:
 *  - raw:        the cube the user sees with the keyboard. Rotations (x/y/z) really turn the cube.
 *  - normalized: the cube rotated so the centers are home; the analysis engines use face letters in this frame.
 * The raw frame is used on screen and in keyboard practice; F2L Lab candidates are produced in the normalized frame,
 * so they are first converted to the raw frame (normalizedMovesToRaw).
 */

export const CROSS_COLOR_FACE: Record<string, Face> = {
  White: "U", Yellow: "D", Orange: "L", Red: "R", Green: "F", Blue: "B",
};

const ROTATION_RE = /^[xyz]/;
export const isRotationToken = (move: string) => ROTATION_RE.test(move);
export const htmOf = (moves: readonly string[]) => moves.filter((m) => !isRotationToken(m)).length;

export function invertMove(move: string): string {
  if (move.endsWith("2")) return move;
  return move.endsWith("'") ? move.slice(0, -1) : `${move}'`;
}

/** Returns the state in the raw frame (scramble + first `step` moves). */
export function rawStateAt(kpuzzle: KPuzzle, scramble: string, moves: readonly string[], step: number): KPattern {
  let p = kpuzzle.defaultPattern().applyAlg(Alg.fromString(scramble));
  for (let i = 0; i < step; i++) p = p.applyMove(moves[i]);
  return p;
}

/** Rotations searched in the same order as `normalizeOrientation`: raw state + these tokens = centers at home. */
function orientationTokens(raw: KPattern): string[] | null {
  const home = (p: KPattern) => p.patternData.CENTERS.pieces.every((c, i) => c === i);
  if (home(raw)) return [];
  for (const xz of ["", "x", "x2", "x'", "z", "z'"]) {
    for (const y of ["", "y", "y2", "y'"]) {
      const tokens = [xz, y].filter(Boolean);
      if (tokens.length && home(raw.applyAlg(Alg.fromString(tokens.join(" "))))) return tokens;
    }
  }
  return null;
}

/**
 * Converts moves written in the normalized frame (face, wide, slice; including rotations) into rotation-free moves
 * that can be applied on the raw cube (rawStart). Since the normalized cube = raw cube + a rotation, the moves are
 * conjugated by that rotation (f2lFrame.mapMoves). The result is verified on the cube every time; if it cannot be
 * verified it returns null (it never produces wrong moves).
 */
export function normalizedMovesToRaw(rawStart: KPattern, normMoves: readonly string[]): string[] | null {
  const omega = orientationTokens(rawStart);
  if (!omega) return null;
  const mapped = mapMoves(normMoves, invert(composeRotations(omega)));
  if (!mapped) return null;
  try {
    const viaNorm = normalizeOrientation(normalizeOrientation(rawStart).applyAlg(Alg.fromString(normMoves.join(" "))));
    const viaRaw = normalizeOrientation(rawStart.applyAlg(Alg.fromString(mapped.join(" "))));
    return viaRaw.isIdentical(viaNorm) ? mapped : null;
  } catch { return null; }
}

export interface CaseSetup {
  face: Face;
  cfg: FaceConfig;
  target: SlotDefinition;
  protectedSlots: SlotDefinition[];
  /** scramble + raw moves up to the start: TwistyPlayer.experimentalSetupAlg */
  setupAlg: string;
  rawStart: KPattern;
}

/**
 * Builds the starting state of an F2L case: the cross face, the target slot and the slots already solved at the start (to be protected).
 * `slotMatch` selects the target slot (F2L Lab and Auto F2L write slot ids differently).
 */
export async function buildCaseSetup(
  record: Pick<SolveRecord, "scramble" | "moves"> & { cfop?: { crossColor?: string } },
  startStep: number,
  slotMatch: (slot: SlotDefinition) => boolean
): Promise<CaseSetup> {
  const color = record.cfop?.crossColor;
  const face = color ? CROSS_COLOR_FACE[color] : undefined;
  if (!face) throw new Error("The Cross color is unknown.");
  if (!Number.isInteger(startStep) || startStep < 0 || startStep > record.moves.length) throw new Error("Invalid start step.");
  const kpuzzle = await cube3x3x3.kpuzzle();
  const cfg = getFaceConfigs(kpuzzle)[face];
  const target = cfg.slots.find(slotMatch);
  if (!target) throw new Error("Target slot not found.");
  const rawMoves = record.moves.map((m) => m.move);
  const rawStart = rawStateAt(kpuzzle, record.scramble, rawMoves, startStep);
  const normStart = normalizeOrientation(rawStart);
  const protectedSlots = cfg.slots.filter((s) => s !== target && isSlotSolved(normStart, s));
  return {
    face, cfg, target, protectedSlots, rawStart,
    setupAlg: [record.scramble, ...rawMoves.slice(0, startStep)].filter(Boolean).join(" "),
  };
}

/** Are Cross + target slot + protected slots solved? (takes the raw state and checks it normalized) */
export function goalReached(rawState: KPattern, setup: Pick<CaseSetup, "cfg" | "target" | "protectedSlots">): boolean {
  const norm = normalizeOrientation(rawState);
  return isCrossSolved(norm, setup.cfg) && isSlotSolved(norm, setup.target) &&
    setup.protectedSlots.every((s) => isSlotSolved(norm, s));
}

/**
 * TwistyPlayer.experimentalStickeringMaskOrbits text: Cross edges, target slot and protected slots normal,
 * the remaining pieces dimmed. Piece order is the piece id in the solved cube (same order as cubeSlots).
 */
export function buildHighlightMask(setup: Pick<CaseSetup, "cfg" | "target" | "protectedSlots">): string {
  const edges = new Set<number>(setup.cfg.crossEdges);
  const corners = new Set<number>();
  for (const s of [setup.target, ...setup.protectedSlots]) {
    edges.add(s.edge);
    corners.add(s.corner);
  }
  const orbit = (n: number, on: Set<number>) => Array.from({ length: n }, (_, i) => (on.has(i) ? "-" : "D")).join("");
  return `EDGES:${orbit(12, edges)},CORNERS:${orbit(8, corners)},CENTERS:------`;
}

// ---------- Pair cards ----------

export interface PairCard {
  key: string;
  /** P number in the replay (f2lPairs order) */
  number: number;
  slotId: string;
  startStep: number;
  endStep: number;
  htm: number;
  elapsedMs: number;
  hasRotation: boolean;
  /** Reason for a card that cannot be analyzed */
  disabledReason?: string;
}

/** Number of moves made up to time t (inclusive). */
function stepAtMs(moves: readonly { timestampMs: number }[], ms: number): number {
  let n = 0;
  while (n < moves.length && moves[n].timestampMs <= ms) n++;
  return n;
}

/**
 * Builds a range card for each F2L pair from the saved CFOP analysis. A pair's range runs from the moment the previous
 * slot placement (Cross for the first pair) finished to its own placement; same split as Auto F2L.
 * There are no cards for slots that were already solved from the start via X-Cross.
 */
function analyzerPairCards(record: Pick<SolveRecord, "moves" | "cfop">): PairCard[] {
  const cfop = record.cfop;
  if (!cfop?.cross || !Array.isArray(cfop.f2lPairs)) return [];
  const active = cfop.f2lPairs
    .map((pair, idx) => ({ pair, number: idx + 1 }))
    .filter(({ pair }) => !pair.isXCross && pair.insertion)
    .sort((a, b) => a.pair.insertion!.endMs - b.pair.insertion!.endMs || a.pair.slotIdx - b.pair.slotIdx);

  const cards: PairCard[] = [];
  let startMs = cfop.cross.endMs;
  for (const { pair, number } of active) {
    const endMs = pair.insertion!.endMs;
    const startStep = stepAtMs(record.moves, startMs);
    const endStep = stepAtMs(record.moves, endMs);
    const segment = record.moves.slice(startStep, endStep);
    const card: PairCard = {
      key: `${number}-${pair.slotId}`,
      number, slotId: pair.slotId, startStep, endStep,
      htm: segment.filter((m) => !m.isRotation && !isRotationToken(m.move)).length,
      elapsedMs: Math.max(0, endMs - startMs),
      hasRotation: segment.some((m) => m.isRotation || isRotationToken(m.move)),
    };
    if (endStep <= startStep) card.disabledReason = "This slot was placed on the same move as the previous slot; it cannot be inspected separately.";
    cards.push(card);
    startMs = Math.max(startMs, endMs);
  }
  return cards;
}

/**
 * The analyzer reports a slot's LAST solved moment as its "placement end". But a user can place a pair and then
 * temporarily break and rebuild it to prepare the next pair (e.g. F U R U' R' F'); then the card swallows the next pair's
 * moves too, and the moves after the real end are written to this pair.
 * So each card's end is verified from the cube: the step where the target slot is solved for the first time (while Cross and earlier
 * slots are in place) and stays solved for at least one move. If none is found the analyzer boundary is kept. The next card starts at this end.
 */
function refineCardEnds(kpuzzle: KPuzzle, record: Pick<SolveRecord, "scramble" | "moves" | "cfop">, cards: PairCard[]): PairCard[] {
  const face = record.cfop?.crossColor ? CROSS_COLOR_FACE[record.cfop.crossColor] : undefined;
  if (!face || cards.length === 0) return cards;
  const cfg = getFaceConfigs(kpuzzle)[face];
  const moves = record.moves;
  const lastEnd = Math.max(...cards.map((c) => c.endStep));
  const states: KPattern[] = [];
  let p = kpuzzle.defaultPattern().applyAlg(Alg.fromString(record.scramble));
  states.push(normalizeOrientation(p));
  for (let i = 0; i < Math.min(lastEnd + 1, moves.length); i++) {
    p = p.applyMove(moves[i].move);
    states.push(normalizeOrientation(p));
  }

  const out: PairCard[] = [];
  const done: string[] = [];
  let startStep = cards[0].startStep;
  let startMs = record.cfop?.cross?.endMs ?? 0;
  for (const card of cards) {
    const slot = cfg.slots.find((s) => s.slotId === card.slotId);
    let endStep = card.endStep;
    const begin = states[startStep];
    // If the slot is already solved at the start (the card will be disabled), the boundary is not changed.
    if (slot && begin && !card.disabledReason && !isSlotSolved(begin, slot)) {
      for (let e = startStep + 1; e < card.endStep; e++) {
        const here = states[e], next = states[e + 1];
        if (!here || !next) break;
        const intact = (st: KPattern) => isCrossSolved(st, cfg) && isSlotSolved(st, slot)
          && done.every((id) => { const d = cfg.slots.find((x) => x.slotId === id); return d ? isSlotSolved(st, d) : true; });
        if (intact(here) && intact(next)) { endStep = e; break; }
      }
    }
    const segment = moves.slice(startStep, endStep);
    const endMs = endStep > 0 ? moves[endStep - 1].timestampMs : startMs;
    out.push({
      ...card, startStep, endStep,
      htm: segment.filter((m) => !m.isRotation && !isRotationToken(m.move)).length,
      elapsedMs: Math.max(0, endMs - startMs),
      hasRotation: segment.some((m) => m.isRotation || isRotationToken(m.move)),
      disabledReason: endStep <= startStep ? "This slot was placed on the same move as the previous slot; it cannot be inspected separately." : undefined,
    });
    if (endStep > startStep) { done.push(card.slotId); startStep = endStep; startMs = Math.max(startMs, endMs); }
  }
  return out;
}

/** A range card for each F2L pair: the analyzer's split, with ends corrected by verifying against the cube state. */
export async function buildPairCards(record: Pick<SolveRecord, "scramble" | "moves" | "cfop">): Promise<PairCard[]> {
  const cards = analyzerPairCards(record);
  if (cards.length === 0) return cards;
  try {
    return refineCardEnds(await cube3x3x3.kpuzzle(), record, cards);
  } catch {
    return cards;
  }
}
