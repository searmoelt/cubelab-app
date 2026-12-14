import { cube3x3x3 } from "cubing/puzzles";
import { Alg } from "cubing/alg";
import type { KPattern, KPuzzle } from "cubing/kpuzzle";
import {
  ALL_FACES,
  getFaceConfigs,
  normalizeOrientation,
  isCornerSolved,
  isCrossSolved,
  isEdgeSolved,
  isSlotSolved,
  isTemporaryDisturbance,
} from "@/lib/cubeSlots";
import type { Face, FaceConfig, SlotDefinition } from "@/lib/cubeSlots";
import type {
  MoveRecord,
  CfopAnalysis,
  CfopStageMetric,
  F2lPairSplit,
  F2lTimelineEvent,
} from "@/types/solve";

type FaceKey = Face;
type DynamicFaceMap = FaceConfig;

/** When the real cross face's F2L finishes, at least this many (last layer) moves remain. */
const MIN_LAST_LAYER_HTM = 4;

const FACE_ORDER: FaceKey[] = ["D", "U", "F", "B", "L", "R"];

// Bump when the analysis rules change: saved solves are reanalyzed with the new rules on load.
// 2: the merged-block definition was generalized (blocks outside the last layer also count as pairing).
// 3: the Cross face is no longer "the first cross solved" but the face whose slots are solved with the most separate progress.
// 4: when progress ties in Cross face selection, the face whose F2L finishes before the cube is fully solved is preferred.
// 5: the face that completes Cross + 4 slots before the last layer (at least 4 HTM) comes before the progress score.
// 6: Cross color names are English (White, Yellow, ...) instead of the old localized names.
// 7: a pair carried as an intact block (F U R U' R' F') counts as a temporary disturbance.
export const CFOP_ANALYSIS_VERSION = 7;

const FACE_COLORS: Record<FaceKey, string> = {
  U: "White",
  L: "Orange",
  F: "Green",
  R: "Red",
  B: "Blue",
  D: "Yellow",
};

const cachedBlockSets = new Map<string, Set<string>>();

// Generates ALL valid 1x1x2 block positions where a corner + edge pair (slot) can be found.
// A BFS starts from the solved block and uses only moves that do not break the block (that turn both pieces or
// touch neither), so the block counts as "paired" whether it is in the last layer, in the slot or in another
// slot (corner/edge side by side with the right relative orientation).
// Key format: `${cornerPos}-${cornerOri}-${edgePos}-${edgeOri}`.
function getValidJoinedBlockSet(kpuzzle: KPuzzle, slot: SlotDefinition): Set<string> {
  const cacheKey = `${slot.corner}-${slot.edge}`;
  const existing = cachedBlockSets.get(cacheKey);
  if (existing) return existing;

  const keyOf = (st: KPattern): string => {
    const cp = st.patternData.CORNERS.pieces;
    const co = st.patternData.CORNERS.orientation;
    const ep = st.patternData.EDGES.pieces;
    const eo = st.patternData.EDGES.orientation;
    const cPos = cp.indexOf(slot.corner);
    const ePos = ep.indexOf(slot.edge);
    return `${cPos}-${co[cPos]}-${ePos}-${eo[ePos]}`;
  };

  const start = kpuzzle.defaultPattern();
  const valid = new Set<string>([keyOf(start)]);
  const queue: KPattern[] = [start];
  while (queue.length > 0) {
    const state = queue.shift() as KPattern;
    const cPos = state.patternData.CORNERS.pieces.indexOf(slot.corner);
    const ePos = state.patternData.EDGES.pieces.indexOf(slot.edge);
    for (const face of ALL_FACES) {
      for (const mod of ["", "'", "2"]) {
        const next = state.applyMove(`${face}${mod}`);
        const cMoved = next.patternData.CORNERS.pieces.indexOf(slot.corner) !== cPos;
        const eMoved = next.patternData.EDGES.pieces.indexOf(slot.edge) !== ePos;
        if (cMoved !== eMoved) continue; // the block breaks
        const key = keyOf(next);
        if (!valid.has(key)) {
          valid.add(key);
          queue.push(next);
        }
      }
    }
  }

  cachedBlockSets.set(cacheKey, valid);
  return valid;
}

function isAllF2lSolved(state: KPattern, cfg: DynamicFaceMap): boolean {
  return isCrossSolved(state, cfg) && cfg.slots.every((s) => isSlotSolved(state, s));
}

function isOllSolved(state: KPattern, cfg: DynamicFaceMap): boolean {
  if (!isAllF2lSolved(state, cfg)) return false;
  const co = state.patternData.CORNERS.orientation;
  const eo = state.patternData.EDGES.orientation;
  return (
    cfg.lastLayerCorners.every((c) => co[c] === 0) &&
    cfg.lastLayerEdges.every((e) => eo[e] === 0)
  );
}
function isCubeSolved(state: KPattern): boolean {
  const cp = state.patternData.CORNERS.pieces;
  const co = state.patternData.CORNERS.orientation;
  const ep = state.patternData.EDGES.pieces;
  const eo = state.patternData.EDGES.orientation;
  for (let i = 0; i < 8; i++) {
    if (cp[i] !== i || co[i] !== 0) return false;
  }
  for (let i = 0; i < 12; i++) {
    if (ep[i] !== i || eo[i] !== 0) return false;
  }
  return true;
}

function isSolvedUpToAuf(state: KPattern, llFace: FaceKey): boolean {
  if (isCubeSolved(state)) return true;
  for (const mod of ["", "'", "2"]) {
    if (isCubeSolved(state.applyMove(`${llFace}${mod}`))) return true;
  }
  return false;
}

function isTrueJoinedBlock(
  state: KPattern,
  slot: SlotDefinition,
  validKeys: Set<string>
): boolean {
  const cp = state.patternData.CORNERS.pieces;
  const co = state.patternData.CORNERS.orientation;
  const ep = state.patternData.EDGES.pieces;
  const eo = state.patternData.EDGES.orientation;

  const cPos = cp.indexOf(slot.corner);
  const ePos = ep.indexOf(slot.edge);
  return validKeys.has(`${cPos}-${co[cPos]}-${ePos}-${eo[ePos]}`);
}

function buildMetric(
  moves: MoveRecord[],
  startIdx: number,
  endIdx: number,
  startMs: number,
  endMs: number
): CfopStageMetric {
  if (endIdx < startIdx) {
    return { durationMs: 0, htmCount: 0, startMs, endMs: startMs };
  }
  const htmCount = moves.slice(startIdx, endIdx + 1).filter((m) => !m.isRotation).length;
  return {
    durationMs: Math.max(0, endMs - startMs),
    htmCount,
    startMs,
    endMs,
  };
}

export async function analyzeCfopSolve(
  scramble: string,
  moves: MoveRecord[],
  totalDurationMs: number
): Promise<CfopAnalysis | undefined> {
  if (moves.length === 0) return undefined;

  try {
    const kpuzzle = await cube3x3x3.kpuzzle();
    const faceMaps = getFaceConfigs(kpuzzle);

    let rawState = kpuzzle.defaultPattern().applyAlg(Alg.fromString(scramble));
    const states = moves.map((m) => {
      rawState = rawState.applyMove(m.move);
      return normalizeOrientation(rawState);
    });

    // 1. CROSS: pick and lock the cross face.
    // The "first cross solved" is not simply taken: another face's cross can appear by chance during the moves and
    // break right away. Since the cube is fully solved at the end of the solve, every face's "cross + 4 slots" is completed at the latest
    // in the last moves; the real cross face does it BEFORE the last layer (OLL/PLL) starts.
    // Faces are compared in this order:
    //   1) the face that completes cross + 4 slots at least MIN_LAST_LAYER_HTM moves before the end of the solve
    //      (F2L is done, only the last layer remains). The margin threshold stops faces that look "complete" by chance
    //      one move before the last from beating the real face.
    //   2) the number of separate moments when the solved-slot count (while the cross is intact) reached a new high
    //      (on the real face slots are solved one by one; on a chance cross they appear all at once),
    //   3) the first cross solved.
    const isWholeCubeSolved = (state: KPattern) =>
      Array.from({ length: 12 }, (_, e) => e).every((e) => isEdgeSolved(state, e)) &&
      Array.from({ length: 8 }, (_, c) => c).every((c) => isCornerSolved(state, c));
    let wholeSolvedIdx = states.length;
    for (let i = 0; i < states.length; i++) {
      if (isWholeCubeSolved(states[i])) {
        wholeSolvedIdx = i;
        break;
      }
    }
    const solveEndIdx = Math.min(wholeSolvedIdx, states.length - 1);
    // htmUpTo[i]: number of non-rotation moves in the first i+1 moves
    const htmUpTo: number[] = [];
    moves.forEach((m, i) => htmUpTo.push((htmUpTo[i - 1] ?? 0) + (m.isRotation ? 0 : 1)));

    let lockedFace: FaceKey | null = null;
    let crossEndIdx = -1;

    let best: { early: number; progress: number; cross: number } | null = null;
    for (const face of FACE_ORDER) {
      const faceCfg = faceMaps[face];
      let firstCross = -1;
      let runningMax = -1;
      let progress = 0;
      let f2lCompleteIdx = -1;
      for (let i = 0; i < states.length; i++) {
        if (!isCrossSolved(states[i], faceCfg)) continue;
        if (firstCross === -1) firstCross = i;
        const solvedSlots = faceCfg.slots.filter((sl) => isSlotSolved(states[i], sl)).length;
        if (solvedSlots > runningMax) {
          runningMax = solvedSlots;
          progress++;
        }
        if (f2lCompleteIdx === -1 && solvedSlots === faceCfg.slots.length) f2lCompleteIdx = i;
      }
      if (firstCross === -1) continue;

      const early =
        f2lCompleteIdx !== -1 && f2lCompleteIdx < solveEndIdx &&
        htmUpTo[solveEndIdx] - htmUpTo[f2lCompleteIdx] >= MIN_LAST_LAYER_HTM
          ? 1
          : 0;
      if (
        best === null ||
        early > best.early ||
        (early === best.early && progress > best.progress) ||
        (early === best.early && progress === best.progress && firstCross < best.cross)
      ) {
        best = { early, progress, cross: firstCross };
        lockedFace = face;
        crossEndIdx = firstCross;
      }
    }

    if (lockedFace === null || crossEndIdx === -1) return undefined;

    const cfg = faceMaps[lockedFace];
    const crossEndMs = moves[crossEndIdx].timestampMs;
    const crossMetric = buildMetric(moves, 0, crossEndIdx, 0, crossEndMs);

    // 2. EXACT F2L END: the first moment when Cross + 4 slots are solved at the same time
    let f2lEndIdx = -1;
    for (let i = crossEndIdx; i < states.length; i++) {
      if (isAllF2lSolved(states[i], cfg)) {
        f2lEndIdx = i;
        break;
      }
    }

    const searchLimit = f2lEndIdx !== -1 ? f2lEndIdx : states.length - 1;
    const f2lTotalMs = f2lEndIdx !== -1 ? Math.max(0, moves[f2lEndIdx].timestampMs - crossEndMs) : null;

// 3. REAL X-CROSS AND ACTIVE SLOT COMPLETION DETECTION
    // X-Cross is determined only by the picture at the moment Cross finishes; it does not change even if it breaks later.
    const confirmedXCrossSlots = new Set<number>();
    const activeSlotInsertIdx = new Map<number, number>();

    cfg.slots.forEach((slot, sIdx) => {
      if (isSlotSolved(states[crossEndIdx], slot)) confirmedXCrossSlots.add(sIdx);
    });

    cfg.slots.forEach((slot, sIdx) => {
      if (confirmedXCrossSlots.has(sIdx)) return;
      if (!isSlotSolved(states[searchLimit], slot)) return;
      const solvedAt = (i: number) => isSlotSolved(states[i], slot);

      // Start of the last range in which the slot stays solved without interruption until the end of F2L
      let start = searchLimit;
      while (start - 1 > crossEndIdx && solvedAt(start - 1)) start--;

    // If the disturbance before it was only temporary, the real placement is the earlier solved moment.
    // Two kinds of temporary disturbance: the pair stays in one face's layer (F' ... F), or the pair is
    // carried around as an intact corner+edge block the whole time (F U R U' R' F').
    const joinedKeys = getValidJoinedBlockSet(kpuzzle, slot);
    const staysJoined = (from: number, to: number): boolean => {
      for (let m = from + 1; m < to; m++) {
        if (!isTrueJoinedBlock(states[m], slot, joinedKeys)) return false;
      }
      return true;
    };
    for (;;) {
      let j = start - 1;
      while (j > crossEndIdx && !solvedAt(j)) j--;
      if (
        j <= crossEndIdx ||
        !(isTemporaryDisturbance(states, slot, j, start) || staysJoined(j, start))
      ) {
        break;
      }
        start = j;
        while (start - 1 > crossEndIdx && solvedAt(start - 1)) start--;
      }

      // Placement: the first moment the slot is solved while Cross is intact (a moment that looks solved while Cross is broken does not count)
      let insertIdx = start;
      while (
        insertIdx < searchLimit &&
        !(solvedAt(insertIdx) && isCrossSolved(states[insertIdx], cfg))
      ) {
        insertIdx++;
      }
      activeSlotInsertIdx.set(sIdx, insertIdx);
    });

    const xcrossSlotsCount = confirmedXCrossSlots.size;
    const crossType: CfopAnalysis["crossType"] =
      xcrossSlotsCount >= 4
        ? "XXXX-Cross" // Cross and 4 slots completed at the same time (F2L first, cross last)
        : xcrossSlotsCount === 3
        ? "XXX-Cross"
        : xcrossSlotsCount === 2
        ? "XX-Cross"
        : xcrossSlotsCount === 1
        ? "X-Cross"
        : "Cross";

    // 4. PER-SLOT PAIRING & INSERTION EVENTS (preserving nested overlaps)
    const rawEvents: { type: "pair" | "insert"; slotIdx: number; slotId: string; endIdx: number }[] = [];

    for (const [sIdx, insIdx] of activeSlotInsertIdx.entries()) {
      const slot = cfg.slots[sIdx];
      const validBlockKeys = getValidJoinedBlockSet(kpuzzle, slot);

      // Start of the paired block that continues uninterrupted RIGHT before the placement.
      // If the block is not paired right before the placement (e.g. keyhole), do not take an older
      // pairing; pairing stays unknown (null).
      let joinIdx = -1;
      for (let i = insIdx - 1; i >= crossEndIdx; i--) {
        if (isTrueJoinedBlock(states[i], slot, validBlockKeys)) {
          joinIdx = i;
        } else {
          break;
        }
      }

      if (joinIdx !== -1) {
        rawEvents.push({ type: "pair", slotIdx: sIdx, slotId: slot.slotId, endIdx: joinIdx });
      }
      rawEvents.push({ type: "insert", slotIdx: sIdx, slotId: slot.slotId, endIdx: insIdx });
    }

    // Sort all events chronologically. For events ending on the same move, PLACEMENT comes first: the slot being placed takes
    // the moves up to that move, and another pair paired on the same move is left with 0 moves (lookahead).
    // The reverse order left the placement at 0ms/0 HTM and showed it like a "Skip".
    rawEvents.sort((a, b) => {
      if (a.endIdx !== b.endIdx) return a.endIdx - b.endIdx;
      if (a.type !== b.type) return a.type === "insert" ? -1 : 1;
      return a.slotIdx - b.slotIdx;
    });

    const f2lTimeline: F2lTimelineEvent[] = [];
    const f2lPairings: CfopStageMetric[] = [];
    const f2lInsertions: CfopStageMetric[] = [];

    // Store each slotIdx's own pairing and insertion metrics separately (never mixed into another slot)
    const pairingBySlot = new Map<number, CfopStageMetric>();
    const insertionBySlot = new Map<number, CfopStageMetric>();

    // Each slot has a single, fixed pair number (f2lPairs order: X-Cross slots first, then the active slots in
    // placement order). Pair/Insert cards and the timeline use the same number.
    const slotNumber = new Map<number, number>();
    [
      ...Array.from(confirmedXCrossSlots).sort((a, b) => a - b),
      ...Array.from(activeSlotInsertIdx.entries())
        .sort((a, b) => a[1] - b[1])
        .map(([sIdx]) => sIdx),
    ].forEach((sIdx, i) => slotNumber.set(sIdx, i + 1));

    let prevIdx = crossEndIdx;

    for (const ev of rawEvents) {
      const prevMs = moves[prevIdx].timestampMs;
      const currMs = moves[ev.endIdx].timestampMs;
      const metric = buildMetric(moves, prevIdx + 1, ev.endIdx, prevMs, currMs);

      if (ev.type === "pair") {
        f2lPairings.push(metric);
        pairingBySlot.set(ev.slotIdx, metric);
        f2lTimeline.push({
          type: "pair",
          label: `Pair #${slotNumber.get(ev.slotIdx)} (${ev.slotId})`,
          slotIdx: ev.slotIdx,
          slotId: ev.slotId,
          metric,
        });
      } else {
        f2lInsertions.push(metric);
        insertionBySlot.set(ev.slotIdx, metric);
        f2lTimeline.push({
          type: "insert",
          label: `Insert #${slotNumber.get(ev.slotIdx)} (${ev.slotId})`,
          slotIdx: ev.slotIdx,
          slotId: ev.slotId,
          metric,
        });
      }

      prevIdx = ev.endIdx;
    }

    // 5. P1-P4 LIST: X-Cross slots first, then the active slots in actual completion order
    const f2lPairs: F2lPairSplit[] = [];

    for (const sIdx of Array.from(confirmedXCrossSlots).sort((a, b) => a - b)) {
      f2lPairs.push({
        slotIdx: sIdx,
        slotId: cfg.slots[sIdx].slotId,
        isXCross: true,
        pairing: null,
        insertion: null,
        totalDurationMs: null,
        totalHtmCount: 0,
      });
    }

    const sortedActiveSlots = Array.from(activeSlotInsertIdx.entries()).sort((a, b) => a[1] - b[1]);
    for (const [sIdx] of sortedActiveSlots) {
      const pMetric = pairingBySlot.get(sIdx) ?? null;
      const iMetric = insertionBySlot.get(sIdx) ?? null;
      const totalHtm = (pMetric?.htmCount ?? 0) + (iMetric?.htmCount ?? 0);
      const totalDur =
        pMetric || iMetric ? (pMetric?.durationMs ?? 0) + (iMetric?.durationMs ?? 0) : null;

      f2lPairs.push({
        slotIdx: sIdx,
        slotId: cfg.slots[sIdx].slotId,
        isXCross: false,
        pairing: pMetric,
        insertion: iMetric,
        totalDurationMs: totalDur,
        totalHtmCount: totalHtm,
      });
    }

    // 6. OLL, PLL and AUF
    let oll: CfopStageMetric | null = null;
    let pll: CfopStageMetric | null = null;
    let auf: CfopStageMetric | null = null;

    if (f2lEndIdx !== -1) {
      const f2lEndMs = moves[f2lEndIdx].timestampMs;
      let ollEndIdx = -1;

      for (let i = f2lEndIdx; i < states.length; i++) {
        if (isOllSolved(states[i], cfg)) {
          ollEndIdx = i;
          break;
        }
      }

      if (ollEndIdx !== -1) {
        const ollEndMs = moves[ollEndIdx].timestampMs;
        oll =
          ollEndIdx <= f2lEndIdx
            ? { durationMs: 0, htmCount: 0, startMs: f2lEndMs, endMs: f2lEndMs }
            : buildMetric(moves, f2lEndIdx + 1, ollEndIdx, f2lEndMs, ollEndMs);

        const lastIdx = moves.length - 1;
        let pllEndIdx = lastIdx;

        for (let i = ollEndIdx; i <= lastIdx; i++) {
          if (isSolvedUpToAuf(states[i], cfg.llFace)) {
            pllEndIdx = i;
            break;
          }
        }

        const pllEndMs = moves[pllEndIdx].timestampMs;

        pll =
          pllEndIdx <= ollEndIdx
            ? { durationMs: 0, htmCount: 0, startMs: ollEndMs, endMs: ollEndMs }
            : buildMetric(moves, ollEndIdx + 1, pllEndIdx, ollEndMs, pllEndMs);

        auf =
          lastIdx <= pllEndIdx
            ? { durationMs: 0, htmCount: 0, startMs: pllEndMs, endMs: pllEndMs }
            : buildMetric(moves, pllEndIdx + 1, lastIdx, pllEndMs, totalDurationMs);
      }
    }

    return {
      crossColor: FACE_COLORS[lockedFace],
      crossType,
      xcrossSlotsCount,
      cross: crossMetric,
      f2lTotalMs,
      f2lTimeline,
      f2lPairings,
      f2lInsertions,
      f2lPairs,
      oll,
      pll,
      auf,
    };
  } catch {
    return undefined;
  }
}