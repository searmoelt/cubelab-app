import { cube3x3x3 } from "cubing/puzzles";
import { Alg } from "cubing/alg";
import type { KPattern, KPuzzle } from "cubing/kpuzzle";
import type { SolveRecord } from "@/types/solve";
import { classifyIsolation, countHtm, percentileMedian, stableSlotCompletions, validSegment, isRotationMove } from "@/lib/autoF2lUtils";
import { getFaceConfigs, normalizeOrientation, isCrossSolved, isSlotSolved, isTemporaryDisturbance } from "@/lib/cubeSlots";
import type { Face, FaceConfig, SlotDefinition } from "@/lib/cubeSlots";
import { formatDuration } from "@/lib/formatTime";

const CROSS_COLOR: Record<string, Face> = {
  White: "U", Yellow: "D", Orange: "L", Red: "R", Green: "F", Blue: "B",
};

interface AnalyzedAttempt extends F2lAttempt { startState: KPattern; }

export interface F2lAttempt {
  solveId: string;
  solveTimeMs: number;
  createdAt: number;
  crossColor: string;
  slotId: string;
  startStep: number;
  endStep: number;
  startMs: number;
  endMs: number;
  elapsedMs: number;
  htm: number;
  sequence: string;
  caseKey: string;
  /** clean means one stable slot completion, no rotations and no other transient solved slot. */
  quality: "clean" | "ambiguous";
  reason?: string;
  protectedSlots: string[];
}
export interface F2lOpportunity {
  solveId: string;
  createdAt: number;
  slotId: string;
  currentHtm: number;
  alternativeHtm: number;
  savedMoves: number;
  currentSequence: string;
  alternativeSequence: string;
  alternativeSolveId: string;
  startStep: number;
  endStep: number;
  caseKey: string;
  proof: "partial-goal";
}
export interface AutoF2lReport {
  solveCount: number;
  validSolveCount: number;
  rejectedSolves: number;
  xcrossSolveCount: number;
  xcrossSlotCount: number;
  attempts: F2lAttempt[];
  cleanCount: number;
  ambiguousCount: number;
  averageCleanHtm: number | null;
  medianCleanHtm: number | null;
  distinctCases: number;
  repeatedCases: number;
  opportunities: F2lOpportunity[];
  errors: string[];
}

// The coach's slot ids (RF, LF, RB, LB) are kept as before: side faces are written in U D L R F B order.
// Which of two slots finishing on the same move gets the attempt depends on the alphabetical order of the id,
// so changing the ids would change the distribution of ambiguous attempts.
const COACH_SIDE_ORDER: Face[] = ["U", "D", "L", "R", "F", "B"];
/** The coach's slot id (e.g. "RF"): side faces are written in U D L R F B order. */
export function coachSlotId(sideFaces: readonly Face[]): string {
  return [...sideFaces].sort((a, b) => COACH_SIDE_ORDER.indexOf(a) - COACH_SIDE_ORDER.indexOf(b)).join("");
}
let coachConfigs: Record<Face, FaceConfig> | null = null;
function getCoachConfigs(kpuzzle: KPuzzle): Record<Face, FaceConfig> {
  if (coachConfigs) return coachConfigs;
  const shared = getFaceConfigs(kpuzzle);
  const mapped = {} as Record<Face, FaceConfig>;
  for (const face of Object.keys(shared) as Face[]) {
    mapped[face] = {
      ...shared[face],
      slots: shared[face].slots.map((slot) => ({
        ...slot,
        slotId: coachSlotId(slot.sideFaces),
      })),
    };
  }
  coachConfigs = mapped;
  return mapped;
}

function allF2lSolved(state: KPattern, cfg: FaceConfig): boolean {
  return isCrossSolved(state, cfg) && cfg.slots.every(s => isSlotSolved(state, s));
}
function targetSignature(state: KPattern, slot: SlotDefinition, face: Face, protectedSlots: string[]): string {
  const cp = state.patternData.CORNERS.pieces;
  const ep = state.patternData.EDGES.pieces;
  const co = state.patternData.CORNERS.orientation;
  const eo = state.patternData.EDGES.orientation;
  const cpos = cp.indexOf(slot.corner);
  const epos = ep.indexOf(slot.edge);
  // Deliberately strict: no AUF or slot-rotation equivalence in the first version.
  // Candidate moves are verified on the full starting pattern before display.
  return [face, slot.slotId, protectedSlots.slice().sort().join("-"),
    cpos, co[cpos], epos, eo[epos], state.patternData.CENTERS.pieces.join(".")].join("|");
}

function applyMoves(state: KPattern, sequence: string): KPattern | null {
  try { return normalizeOrientation(state.applyAlg(Alg.fromString(sequence)), true); }
  catch { return null; }
}

function extractOne(solve: SolveRecord, kpuzzle: KPuzzle, configs: Record<Face, FaceConfig>): {
  attempts: AnalyzedAttempt[]; xcross: number; error?: string;
} {
  const color = solve.cfop?.crossColor;
  const face = color ? CROSS_COLOR[color] : undefined;
  if (!color || !face || !solve.cfop?.cross || !Array.isArray(solve.moves) || solve.moves.length === 0) {
    return { attempts: [], xcross: 0, error: "CFOP/Cross record is missing" };
  }
  if (solve.penalty === "DNF") return { attempts: [], xcross: 0, error: "DNF" };
  const cfg = configs[face];
  if (cfg.slots.length !== 4 || cfg.crossEdges.length !== 4) {
    return { attempts: [], xcross: 0, error: "Slot map could not be verified" };
  }
  // Raw patterns preserve the exact keyboard coordinate frame; normalized
  // patterns are used only for querying piece positions.
  let raw = kpuzzle.defaultPattern().applyAlg(Alg.fromString(solve.scramble));
  const rawStates = [raw];
  const states = [normalizeOrientation(raw, true)];
  for (const move of solve.moves) {
    raw = raw.applyMove(move.move);
    rawStates.push(raw);
    states.push(normalizeOrientation(raw, true));
  }
  let crossStep = -1;
  for (let i = 1; i < states.length; i++) {
    if (isCrossSolved(states[i], cfg)) { crossStep = i; break; }
  }
  if (crossStep < 0) return { attempts: [], xcross: 0, error: "Cross not found" };
  const actualCrossTime = solve.moves[crossStep - 1].timestampMs;
  const recordedCrossTime = solve.cfop.cross.endMs;
  if (!Number.isFinite(recordedCrossTime) || Math.abs(actualCrossTime - recordedCrossTime) > 50) {
    return { attempts: [], xcross: 0, error: "The recorded and computed Cross do not match" };
  }
  let endStep = -1;
  for (let i = crossStep; i < states.length; i++) {
    if (allF2lSolved(states[i], cfg)) { endStep = i; break; }
  }
  if (endStep < 0) return { attempts: [], xcross: 0, error: "The four F2L slots were not completed together" };
  const slotHistory = cfg.slots.map(slot => states.map(p => isSlotSolved(p, slot)));
  // Placement definition is the same as cfopAnalyzer: a temporary disturbance does not erase the earlier placement, placement counts while Cross is intact.
  const crossIntactAtSteps = states.map(p => isCrossSolved(p, cfg));
  const completed = stableSlotCompletions(cfg.slots.map((s, i) => ({ slotId: s.slotId, solvedAtSteps: slotHistory[i] })), crossStep, endStep, {
    crossIntactAtSteps,
    isTemporaryGap: (slotId, prevRunEnd, nextRunStart) =>
      isTemporaryDisturbance(states, cfg.slots.find(s => s.slotId === slotId)!, prevRunEnd, nextRunStart),
  });
  const xcross = completed.filter(c => c.atCross).length;
  const active = completed.filter(c => !c.atCross);
  const attempts: AnalyzedAttempt[] = [];
  let previousStep = crossStep;
  for (const entry of active) {
    const slotIndex = cfg.slots.findIndex(s => s.slotId === entry.slotId);
    const step = entry.completionStep;
    if (!validSegment(previousStep, step, solve.moves.length)) { previousStep = Math.max(previousStep, step); continue; }
    if (slotHistory[slotIndex][previousStep]) { previousStep = step; continue; }
    const movesInSegment = solve.moves.slice(previousStep, step);
    if (!movesInSegment.length) { previousStep = step; continue; }
    const startState = states[previousStep];
    const endState = states[step];
    const protectedSlots = cfg.slots.filter((s, i) => i !== slotIndex && isSlotSolved(startState, s)).map(s => s.slotId);
    const goalSatisfied = isCrossSolved(endState, cfg) && isSlotSolved(endState, cfg.slots[slotIndex]) &&
      protectedSlots.every(id => isSlotSolved(endState, cfg.slots.find(s => s.slotId === id)!));
    const sameStep = active.filter(c => c.completionStep === step).length > 1;
    const interleaved = classifyIsolation(slotHistory, slotIndex, previousStep, step) === "interleaved";
    const hasRotations = movesInSegment.some(m => m.isRotation || isRotationMove(m.move));
    const clean = goalSatisfied && !sameStep && !interleaved && !hasRotations;
    const reason = !goalSatisfied ? "Slots that should be preserved changed"
      : sameStep ? "Two slots completed on the same move"
      : interleaved ? "Events of another slot fall in the same range"
      : hasRotations ? "The move range contains a cube rotation"
      : undefined;
    const startMs = previousStep > 0 ? solve.moves[previousStep - 1].timestampMs : 0;
    const endMs = solve.moves[step - 1].timestampMs;
    attempts.push({
      solveId: solve.id, solveTimeMs: solve.durationMs, createdAt: solve.createdAt,
      crossColor: color, slotId: entry.slotId, startStep: previousStep, endStep: step,
      startMs, endMs, elapsedMs: Math.max(0, endMs - startMs), htm: countHtm(movesInSegment),
      sequence: movesInSegment.map(m => m.move).join(" "),
      // Group matching normalized piece configurations. Every candidate
      // is nevertheless re-executed in the actual raw keyboard frame.
      caseKey: targetSignature(startState, cfg.slots[slotIndex], face, protectedSlots),
      quality: clean ? "clean" : "ambiguous", reason, protectedSlots,
      startState: rawStates[previousStep],
    });
    previousStep = step;
  }
  return { attempts, xcross };
}

export async function buildAutoF2lReport(
  allSolves: readonly SolveRecord[], limit = 30,
  onProgress?: (completed: number, total: number) => void,
): Promise<AutoF2lReport> {
  const kpuzzle = await cube3x3x3.kpuzzle();
  const configs = getCoachConfigs(kpuzzle);
  const selected = [...allSolves].sort((a, b) => b.createdAt - a.createdAt).slice(0, Math.max(1, Math.min(100, limit)));
  const attempts: AnalyzedAttempt[] = [];
  const errors: string[] = [];
  let validSolveCount = 0;
  let xcrossSolveCount = 0;
  let xcrossSlotCount = 0;
  for (let i = 0; i < selected.length; i++) {
    const solve = selected[i];
    try {
      const res = extractOne(solve, kpuzzle, configs);
      if (res.error) {
        if (errors.length < 6) errors.push(`${formatDuration(solve.durationMs)}: ${res.error}`);
      } else {
        validSolveCount++;
        if (res.xcross) xcrossSolveCount++;
        xcrossSlotCount += res.xcross;
        attempts.push(...res.attempts);
      }
    } catch (e) {
      if (errors.length < 6) errors.push(`${formatDuration(solve.durationMs)}: ${e instanceof Error ? e.message : "Unknown error"}`);
    }
    onProgress?.(i + 1, selected.length);
    // Yield to the browser; this is a read-only analysis and does not touch storage.
    if (i % 5 === 4) await new Promise<void>(resolve => setTimeout(resolve, 0));
  }
  const clean = attempts.filter(a => a.quality === "clean" && a.htm > 0);
  const byCase = new Map<string, AnalyzedAttempt[]>();
  for (const a of clean) {
    const rows = byCase.get(a.caseKey) ?? [];
    rows.push(a); byCase.set(a.caseKey, rows);
  }
  const opportunities: F2lOpportunity[] = [];
  // Compare only repeated exact cases.  All proposed raw move sequences are
  // executed against the CURRENT target's actual raw starting state and must
  // preserve the Cross, target and previously completed slots.
  for (const rows of byCase.values()) {
    if (rows.length < 2) continue;
    for (const current of rows) {
      const others = rows.filter(a => a !== current && a.htm + 1 < current.htm && a.sequence !== current.sequence);
      if (!others.length) continue;
      const face = CROSS_COLOR[current.crossColor];
      const cfg = configs[face];
      const slot = cfg.slots.find(s => s.slotId === current.slotId)!;
      for (const alternative of others.sort((a, b) => a.htm - b.htm)) {
        const finished = applyMoves(current.startState, alternative.sequence);
        if (!finished || !isCrossSolved(finished, cfg) || !isSlotSolved(finished, slot)) continue;
        if (!current.protectedSlots.every(id => isSlotSolved(finished, cfg.slots.find(s => s.slotId === id)!))) continue;
        opportunities.push({
          solveId: current.solveId, createdAt: current.createdAt, slotId: current.slotId,
          currentHtm: current.htm, alternativeHtm: alternative.htm,
          savedMoves: current.htm - alternative.htm, currentSequence: current.sequence,
          alternativeSequence: alternative.sequence, alternativeSolveId: alternative.solveId,
          startStep: current.startStep, endStep: current.endStep, caseKey: current.caseKey,
          proof: "partial-goal",
        });
        break;
      }
    }
  }
  opportunities.sort((a, b) => b.savedMoves - a.savedMoves || b.createdAt - a.createdAt);
  const htmValues = clean.map(a => a.htm);
  return {
    solveCount: selected.length, validSolveCount, rejectedSolves: selected.length - validSolveCount,
    xcrossSolveCount, xcrossSlotCount,
    // startState is only for internal computation; it is not put into the report.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    attempts: attempts.map(({ startState: _unused, ...a }) => a),
    cleanCount: clean.length, ambiguousCount: attempts.length - clean.length,
    averageCleanHtm: htmValues.length ? htmValues.reduce((a, b) => a + b, 0) / htmValues.length : null,
    medianCleanHtm: percentileMedian(htmValues), distinctCases: byCase.size,
    repeatedCases: [...byCase.values()].filter(rows => rows.length >= 2).length,
    opportunities: opportunities.slice(0, 15), errors,
  };
}
