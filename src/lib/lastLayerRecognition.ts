/**
 * Read-only OLL/PLL recognition for recorded CFOP solves.
 *
 * V1 deliberately avoids inferring the user's exact algorithm from the move string:
 * different algorithms can solve the same case. It matches the *cube state* against
 * the existing, validated Trainer catalog, accounting for AUF, y orientations,
 * and all six possible Cross faces.
 *
 * No localStorage writes. No changes to the existing timer, Trainer or CFOP analyzer.
 */
import { Alg } from "cubing/alg";
import { cube3x3x3 } from "cubing/puzzles";
import type { KPattern, KPuzzle, KTransformation } from "cubing/kpuzzle";
import type { MoveRecord, SolveRecord } from "@/types/solve";
import {
  loadTrainerCases,
  normalizeTrainerOrientation,
  type TrainerCase,
} from "@/lib/ollPllTrainer";

type Face = "U" | "D" | "F" | "B" | "L" | "R";
type CaseStatus = "matched" | "skip" | "unknown" | "ambiguous";
const FACES: Face[] = ["U", "D", "F", "B", "L", "R"];
const CROSS_COLOR: Record<Face, string> = {
  U: "White", D: "Yellow", F: "Green", B: "Blue", L: "Orange", R: "Red",
};
const OPPOSITE: Record<Face, Face> = {
  U: "D", D: "U", F: "B", B: "F", L: "R", R: "L",
};
const ROTATION_CANDIDATES = ["", "x", "x2", "x'", "z", "z'"].flatMap((side) =>
  ["", "y", "y2", "y'"].map((up) => [side, up].filter(Boolean).join(" ")),
);
const AUFS = ["", "U", "U2", "U'"];
const YAWS = ["", "y", "y2", "y'"];

export interface LastLayerCaseResult {
  status: CaseStatus;
  caseId: string | null;
  caseName: string | null;
  /** Includes all stage overhead (AUF, rotations, pauses); NOT pure execution time. */
  phaseDurationMs: number | null;
  /** Time from previous stage completion to next non-rotation move. NOT pure recognition time. */
  firstMoveDelayMs: number | null;
  /** First-to-last non-rotation move interval, excludes initial reaction. */
  movementSpanMs: number | null;
  htm: number | null;
  stageStartMoveIndex: number | null;
  stageEndMoveIndex: number | null;
}

export interface LastLayerSolveResult {
  solveId: string;
  durationMs: number;
  crossColor: string | null;
  f2lEndMoveIndex: number | null;
  oll: LastLayerCaseResult;
  pll: LastLayerCaseResult;
  note?: string;
}

type Catalog = {
  kpuzzle: KPuzzle;
  topCorners: number[];
  topEdges: number[];
  /** Converts a normalized pattern whose LL is on this face to standard U-LL coordinates. */
  faceRotations: Map<Face, KTransformation>;
  oll: Map<string, Set<string>>;
  pll: Map<string, Set<string>>;
  casesById: Map<string, TrainerCase>;
};

let catalogPromise: Promise<Catalog> | null = null;

function emptyCase(status: CaseStatus = "unknown"): LastLayerCaseResult {
  return {
    status, caseId: null, caseName: null, phaseDurationMs: null,
    firstMoveDelayMs: null, movementSpanMs: null, htm: null,
    stageStartMoveIndex: null, stageEndMoveIndex: null,
  };
}

function addLookup(index: Map<string, Set<string>>, key: string, id: string): void {
  const existing = index.get(key);
  if (existing) existing.add(id);
  else index.set(key, new Set([id]));
}

function centerNormalizedPattern(pattern: KPattern): KPattern {
  return normalizeTrainerOrientation(pattern);
}

function transformationOf(pattern: KPattern): KTransformation | null {
  return centerNormalizedPattern(pattern).experimentalToTransformation();
}

function conjugate(t: KTransformation, rotation: KTransformation): KTransformation {
  // Passive change of coordinates: R^{-1} * T * R.
  return rotation.invert().applyTransformation(t).applyTransformation(rotation);
}

function isF2LComplete(state: KPattern, corners: number[], edges: number[]): boolean {
  const upperC = new Set(corners);
  const upperE = new Set(edges);
  const c = state.patternData.CORNERS;
  const e = state.patternData.EDGES;
  for (let i = 0; i < c.pieces.length; i++) {
    if (!upperC.has(i) && (c.pieces[i] !== i || c.orientation[i] !== 0)) return false;
  }
  for (let i = 0; i < e.pieces.length; i++) {
    if (!upperE.has(i) && (e.pieces[i] !== i || e.orientation[i] !== 0)) return false;
  }
  return true;
}

function isOLLComplete(state: KPattern, corners: number[], edges: number[]): boolean {
  return corners.every((i) => state.patternData.CORNERS.orientation[i] === 0) &&
    edges.every((i) => state.patternData.EDGES.orientation[i] === 0);
}

function isAllSolved(state: KPattern): boolean {
  const c = state.patternData.CORNERS;
  const e = state.patternData.EDGES;
  return c.pieces.every((p, i) => p === i && c.orientation[i] === 0) &&
    e.pieces.every((p, i) => p === i && e.orientation[i] === 0);
}

function orientedKey(state: KPattern, cPositions: number[], ePositions: number[]): string {
  return cPositions.map((p) => state.patternData.CORNERS.orientation[p]).join("") + "/" +
    ePositions.map((p) => state.patternData.EDGES.orientation[p]).join("");
}

function pllKey(state: KPattern, cPositions: number[], ePositions: number[]): string {
  return cPositions.map((p) => state.patternData.CORNERS.pieces[p]).join(",") + "/" +
    ePositions.map((p) => state.patternData.EDGES.pieces[p]).join(",");
}

/** AUF and whole-cube yaw do not change the OLL *case*. */
function ollCanonicalKey(t: KTransformation, cat: Catalog): string {
  let best: string | null = null;
  for (const yaw of YAWS) {
    const oriented = yaw ? conjugate(t, cat.kpuzzle.algToTransformation(yaw)) : t;
    for (const auf of AUFS) {
      const p = auf ? oriented.toKPattern().applyMove(auf) : oriented.toKPattern();
      const key = orientedKey(p, cat.topCorners, cat.topEdges);
      if (best === null || key < best) best = key;
    }
  }
  return best ?? "";
}

async function buildCatalog(): Promise<Catalog> {
  const kpuzzle = await cube3x3x3.kpuzzle();
  const solved = kpuzzle.defaultPattern();
  const turned = solved.applyMove("U");
  const topCorners = turned.patternData.CORNERS.pieces
    .map((piece, i) => piece !== i ? i : -1).filter((i) => i >= 0);
  const topEdges = turned.patternData.EDGES.pieces
    .map((piece, i) => piece !== i ? i : -1).filter((i) => i >= 0);
  const identity = kpuzzle.algToTransformation("");
  const faceRotations = new Map<Face, KTransformation>();
  const up = kpuzzle.algToTransformation("U");
  for (const face of FACES) {
    const faceTurn = kpuzzle.algToTransformation(face);
    for (const alg of ROTATION_CANDIDATES) {
      const r = alg ? kpuzzle.algToTransformation(alg) : identity;
      if (conjugate(faceTurn, r).isIdentical(up)) {
        faceRotations.set(face, r);
        break;
      }
    }
    if (!faceRotations.has(face)) throw new Error(`LL face mapping missing: ${face}`);
  }
  const cat: Catalog = {
    kpuzzle, topCorners, topEdges, faceRotations,
    oll: new Map(), pll: new Map(), casesById: new Map(),
  };
  const cases = await loadTrainerCases();
  for (const entry of cases) {
    if (cat.casesById.has(entry.id)) throw new Error(`Duplicate Trainer case id: ${entry.id}`);
    cat.casesById.set(entry.id, entry);
    const initial = solved.applyAlg(Alg.fromString(entry.setup));
    const t = transformationOf(initial);
    if (!t) continue;
    if (!isF2LComplete(t.toKPattern(), topCorners, topEdges)) continue;
    if (entry.mode === "OLL") {
      if (isOLLComplete(t.toKPattern(), topCorners, topEdges)) continue;
      addLookup(cat.oll, ollCanonicalKey(t, cat), entry.id);
    } else {
      if (!isOLLComplete(t.toKPattern(), topCorners, topEdges)) continue;
      // A single PLL case has multiple orientations and pre/post-AUF positions.
      // Enumerate all (4 yaw * 4 pre-AUF * 4 post-AUF) equivalent states.
      for (const yaw of YAWS) {
        const y = yaw ? kpuzzle.algToTransformation(yaw) : identity;
        const rotated = conjugate(t, y);
        for (const pre of AUFS) {
          const before = pre ? kpuzzle.algToTransformation(pre).applyTransformation(rotated) : rotated;
          for (const post of AUFS) {
            const full = post ? before.applyTransformation(kpuzzle.algToTransformation(post)) : before;
            const pattern = full.toKPattern();
            if (!isOLLComplete(pattern, topCorners, topEdges)) continue;
            addLookup(cat.pll, pllKey(pattern, topCorners, topEdges), entry.id);
          }
        }
      }
    }
  }
  return cat;
}

function getCatalog(): Promise<Catalog> {
  if (!catalogPromise) catalogPromise = buildCatalog().catch((err) => {
    catalogPromise = null;
    throw err;
  });
  return catalogPromise;
}

function canonicalOnU(pattern: KPattern, llFace: Face, cat: Catalog): KPattern | null {
  const raw = transformationOf(pattern);
  const rotation = cat.faceRotations.get(llFace);
  if (!raw || !rotation) return null;
  return conjugate(raw, rotation).toKPattern();
}

function lookupCase(
  statusOrIds: Set<string> | undefined,
  cat: Catalog,
): Pick<LastLayerCaseResult, "status" | "caseId" | "caseName"> {
  if (!statusOrIds || statusOrIds.size === 0) {
    return { status: "unknown", caseId: null, caseName: null };
  }
  if (statusOrIds.size !== 1) {
    return { status: "ambiguous", caseId: null, caseName: null };
  }
  const id = statusOrIds.values().next().value as string;
  return { status: "matched", caseId: id, caseName: cat.casesById.get(id)?.name ?? id };
}

function stageResult(
  moves: MoveRecord[],
  startIdx: number,
  endIdx: number,
  match: Pick<LastLayerCaseResult, "status" | "caseId" | "caseName">,
): LastLayerCaseResult {
  const start = moves[startIdx];
  const end = moves[endIdx];
  if (!start || !end || endIdx < startIdx) return { ...emptyCase(match.status), ...match };
  const segment = moves.slice(startIdx + 1, endIdx + 1).filter((m) => !m.isRotation);
  const first = segment[0];
  const last = segment[segment.length - 1];
  return {
    ...match,
    stageStartMoveIndex: startIdx,
    stageEndMoveIndex: endIdx,
    phaseDurationMs: Math.max(0, end.timestampMs - start.timestampMs),
    firstMoveDelayMs: first ? Math.max(0, first.timestampMs - start.timestampMs) : null,
    movementSpanMs: first && last ? Math.max(0, last.timestampMs - first.timestampMs) : null,
    htm: segment.length,
  };
}

/** Analyze a solve's final layer from stored scramble + move telemetry; never writes storage. */
export async function recognizeLastLayerSolve(
  solve: Pick<SolveRecord, "id" | "scramble" | "durationMs" | "moves" | "cfop">,
): Promise<LastLayerSolveResult> {
  const result: LastLayerSolveResult = {
    solveId: solve.id, durationMs: solve.durationMs,
    crossColor: null, f2lEndMoveIndex: null,
    oll: emptyCase(), pll: emptyCase(),
  };
  if (!solve.moves?.length || !solve.scramble) {
    return { ...result, note: "Scramble or move record is missing" };
  }
  const cat = await getCatalog();
  const preferredCross = FACES.find((face) => CROSS_COLOR[face] === solve.cfop?.crossColor);
  const requestedFaces = preferredCross ? [OPPOSITE[preferredCross], ...FACES.filter((f) => f !== OPPOSITE[preferredCross])] : FACES;
  let raw: KPattern;
  const states: KPattern[] = [];
  try {
    raw = cat.kpuzzle.defaultPattern().applyAlg(Alg.fromString(solve.scramble));
    for (const move of solve.moves) {
      raw = raw.applyMove(move.move);
      states.push(centerNormalizedPattern(raw));
    }
  } catch {
    return { ...result, note: "Invalid scramble or move sequence" };
  }

  // Earliest actual F2L completion wins across all faces. Stored CFOP crossColor
  // is only a tie-breaker: an old/stale label must not force a wrong face at solve end.
  let chosenFace: Face | null = null;
  let f2lEnd = -1;
  for (let i = 0; i < states.length && f2lEnd === -1; i++) {
    for (const face of requestedFaces) {
      const canonical = canonicalOnU(states[i], face, cat);
      if (canonical && isF2LComplete(canonical, cat.topCorners, cat.topEdges)) {
        chosenFace = face;
        f2lEnd = i;
        break;
      }
    }
  }
  if (!chosenFace || f2lEnd < 0) {
    return { ...result, note: "No reliable F2L completion state was found" };
  }

  result.crossColor = CROSS_COLOR[OPPOSITE[chosenFace]];
  result.f2lEndMoveIndex = f2lEnd;
  const ollStart = canonicalOnU(states[f2lEnd], chosenFace, cat);
  if (!ollStart) return { ...result, note: "Cube coordinate transformation failed" };

  const ollAlreadyComplete = isOLLComplete(ollStart, cat.topCorners, cat.topEdges);
  const ollMatch = ollAlreadyComplete
    ? { status: "skip" as const, caseId: null, caseName: null }
    : lookupCase(cat.oll.get(ollCanonicalKey(transformationOf(ollStart)!, cat)), cat);

  let ollEnd = ollAlreadyComplete ? f2lEnd : -1;
  if (ollEnd < 0) {
    for (let i = f2lEnd + 1; i < states.length; i++) {
      const p = canonicalOnU(states[i], chosenFace, cat);
      if (p && isF2LComplete(p, cat.topCorners, cat.topEdges) &&
          isOLLComplete(p, cat.topCorners, cat.topEdges)) {
        ollEnd = i;
        break;
      }
    }
  }
  if (ollEnd < 0) {
    result.oll = { ...emptyCase(ollMatch.status), ...ollMatch };
    return { ...result, note: "The OLL end could not be detected" };
  }
  result.oll = stageResult(solve.moves, f2lEnd, ollEnd, ollMatch);

  const pllStart = canonicalOnU(states[ollEnd], chosenFace, cat);
  if (!pllStart) return { ...result, note: "The PLL start state could not be transformed" };
  const pllAlreadyComplete = AUFS.some((auf) => {
    const p = auf ? pllStart.applyMove(auf) : pllStart;
    return isAllSolved(p);
  });
  const pllMatch = pllAlreadyComplete
    ? { status: "skip" as const, caseId: null, caseName: null }
    : lookupCase(cat.pll.get(pllKey(pllStart, cat.topCorners, cat.topEdges)), cat);

  let pllEnd = pllAlreadyComplete ? ollEnd : -1;
  if (pllEnd < 0) {
    for (let i = ollEnd + 1; i < states.length; i++) {
      const p = canonicalOnU(states[i], chosenFace, cat);
      if (!p) continue;
      if (AUFS.some((auf) => isAllSolved(auf ? p.applyMove(auf) : p))) {
        pllEnd = i;
        break;
      }
    }
  }
  if (pllEnd < 0) {
    result.pll = { ...emptyCase(pllMatch.status), ...pllMatch };
    return { ...result, note: "The PLL end could not be detected" };
  }
  result.pll = stageResult(solve.moves, ollEnd, pllEnd, pllMatch);
  return result;
}

/** One batch call for an automatic summary; failures are reported per solve. */
export async function recognizeLastLayerBatch(
  solves: readonly Pick<SolveRecord, "id" | "scramble" | "durationMs" | "moves" | "cfop">[],
): Promise<LastLayerSolveResult[]> {
  const output: LastLayerSolveResult[] = [];
  for (const solve of solves) {
    try {
      output.push(await recognizeLastLayerSolve(solve));
    } catch (error) {
      output.push({
        solveId: solve.id, durationMs: solve.durationMs,
        crossColor: null, f2lEndMoveIndex: null,
        oll: emptyCase(), pll: emptyCase(),
        note: `Analysis error: ${error instanceof Error ? error.message : "Unknown"}`,
      });
    }
  }
  return output;
}
