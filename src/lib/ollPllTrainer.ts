import { Alg } from "cubing/alg";
import { cube3x3x3 } from "cubing/puzzles";
import type { KPattern } from "cubing/kpuzzle";

// While the algorithms run,
// cubing.js verifies the F2L preservation / OLL / PLL conditions.
// Each case is prepared by applying the inverse of the algorithm to a solved cube.
export type TrainerMode = "OLL" | "PLL";
export type TrainerCrossColor = "white" | "yellow" | "green" | "blue" | "red" | "orange";

// Standard BOY color scheme: U white, D yellow, F green, B blue, R red, L orange.
// First rotate the whole cube, THEN apply the OLL/PLL setup.
// That way LL always stays on U and Cross on D; the standard R/U keyboard moves do not change.
export const TRAINER_CROSS_OPTIONS: {
  color: TrainerCrossColor; label: string; llLabel: string; rotation: string;
}[] = [
  { color: "white", label: "White", llLabel: "Yellow", rotation: "x2 y2" },
  { color: "yellow", label: "Yellow", llLabel: "White", rotation: "" },
  { color: "green", label: "Green", llLabel: "Blue", rotation: "x'" },
  { color: "blue", label: "Blue", llLabel: "Green", rotation: "x" },
  { color: "red", label: "Red", llLabel: "Orange", rotation: "z" },
  { color: "orange", label: "Orange", llLabel: "Red", rotation: "z'" },
];

export function crossRotation(color: TrainerCrossColor): string {
  return TRAINER_CROSS_OPTIONS.find((item) => item.color === color)?.rotation ?? "x2 y2";
}

export function trainerDisplaySetup(trainerCase: TrainerCase, color: TrainerCrossColor): string {
  return [crossRotation(color), trainerCase.setup].filter(Boolean).join(" ");
}

export interface TrainerCase {
  id: string;
  mode: TrainerMode;
  name: string;
  algorithm: string;
  setup: string;
  note: string;
  ollNumber?: number; // Full OLL number; the existing caseId/statistics keys are fixed.
}

interface RawCase {
  id: string;
  mode: TrainerMode;
  name: string;
  algorithm: string;
  note: string;
  ollNumber?: number;
}

// Full 57 OLL + 21 PLL. The algorithms are verified against the cube at startup.
// Source: https://cubedojo.app/algorithms/oll (57 standard numbered OLL cases).
// The nine old OLL caseIds/algorithms are kept EXACTLY; new ids are added after them.
// The guide data (caseId, note and full OLL number) is verified when the app starts.
const LEGACY_OLL_BY_NUMBER: Record<number, Omit<RawCase, "mode" | "ollNumber">> = {
  2: { id: "oll-dot", name: "2-Look: Dot", algorithm: "F R U R' U' F' f R U R' U' f'", note: "Orient the top layer edges" },
  21: { id: "oll-h", name: "H", algorithm: "R U R' U R U' R' U R U2 R'", note: "Corner orientation · H" },
  22: { id: "oll-pi", name: "Pi", algorithm: "R U2 R2 U' R2 U' R2 U2 R", note: "Corner orientation · Pi" },
  23: { id: "oll-headlights", name: "Headlights", algorithm: "R2 D R' U2 R D' R' U2 R'", note: "Corner orientation" },
  24: { id: "oll-t", name: "T", algorithm: "r U R' U' r' F R F'", note: "Corner orientation · T" },
  26: { id: "oll-antisune", name: "Anti-Sune", algorithm: "R U2 R' U' R U' R'", note: "Corner orientation · Anti-Sune" },
  27: { id: "oll-sune", name: "Sune", algorithm: "R U R' U R U2 R'", note: "Corner orientation · Sune" },
  44: { id: "oll-l", name: "2-Look: L", algorithm: "f R U R' U' f'", note: "Orient the top layer edges" },
  45: { id: "oll-line", name: "2-Look: Line", algorithm: "F R U R' U' F'", note: "Orient the top layer edges" },
};

type OllCatalogRow = readonly [ollNumber: number, group: string, algorithm: string];
const FULL_OLL_CATALOG: readonly OllCatalogRow[] = [
  [1, "Dot", "R U2 R2 F R F' U2 R' F R F'"],
  [2, "Dot", "F R U R' U' F' f R U R' U' f'"],
  [3, "Dot", "f R U R' U' f' U' F R U R' U' F'"],
  [4, "Dot", "f R U R' U' f' U F R U R' U' F'"],
  [5, "Squares", "r' U2 R U R' U r"],
  [6, "Squares", "r U2 R' U' R U' r'"],
  [7, "Lightning", "r U R' U R U2 r'"],
  [8, "Lightning", "l' U' L U' L' U2 l"],
  [9, "Fish", "R U R' U' R' F R2 U R' U' F'"],
  [10, "Fish", "R U R' U R' F R F' R U2 R'"],
  [11, "Lightning", "r U R' U R' F R F' R U2 r'"],
  [12, "Lightning", "M' R' U' R U' R' U2 R U' R r'"],
  [13, "Knight", "F U R U' R2 F' R U R U' R'"],
  [14, "Knight", "R' F R U R' F' R F U' F'"],
  [15, "Knight", "r' U' r R' U' R U r' U r"],
  [16, "Knight", "r U r' R U R' U' r U' r'"],
  [17, "Dot", "R U R' U R' F R F' U2 R' F R F'"],
  [18, "Dot", "r U R' U R U2 r2 U' R U' R' U2 r"],
  [19, "Dot", "r' R U R U R' U' M' R' F R F'"],
  [20, "Dot", "r U R' U' M2 U R U' R' U' M'"],
  [21, "OCLL", "R U2 R' U' R U R' U' R U' R'"],
  [22, "OCLL", "R U2 R2 U' R2 U' R2 U2 R"],
  [23, "OCLL", "R2 D' R U2 R' D R U2 R"],
  [24, "OCLL", "r U R' U' r' F R F'"],
  [25, "OCLL", "F' r U R' U' r' F R"],
  [26, "OCLL", "R U2 R' U' R U' R'"],
  [27, "OCLL", "R U R' U R U2 R'"],
  [28, "Corners", "r U R' U' r' R U R U' R'"],
  [29, "Awkward", "R U R' U' R U' R' F' U' F R U R'"],
  [30, "Awkward", "F R' F R2 U' R' U' R U R' F2"],
  [31, "P", "R' U' F U R U' R' F' R"],
  [32, "P", "L U F' U' L' U L F L'"],
  [33, "T", "R U R' U' R' F R F'"],
  [34, "C", "R U R2 U' R' F R U R U' F'"],
  [35, "Fish", "R U2 R2 F R F' R U2 R'"],
  [36, "W", "L' U' L U' L' U L U L F' L' F"],
  [37, "Fish", "F R' F' R U R U' R'"],
  [38, "W", "R U R' U R U' R' U' R' F R F'"],
  [39, "Lightning", "L F' L' U' L U F U' L'"],
  [40, "Lightning", "R' F R U R' U' F' U R"],
  [41, "Awkward", "R U R' U R U2 R' F R U R' U' F'"],
  [42, "Awkward", "R' U' R U' R' U2 R F R U R' U' F'"],
  [43, "P", "F' U' L' U L F"],
  [44, "P", "F U R U' R' F'"],
  [45, "T", "F R U R' U' F'"],
  [46, "C", "R' U' R' F R F' U R"],
  [47, "L", "R' U' R' F R F' R' F R F' U R"],
  [48, "L", "F R U R' U' R U R' U' F'"],
  [49, "L", "r U' r2 U r2 U r2 U' r"],
  [50, "L", "r' U r2 U' r2 U' r2 U r'"],
  [51, "Lines", "F U R U' R' U R U' R' F'"],
  [52, "Lines", "R U R' U R U' B U' B' R'"],
  [53, "L", "l' U2 L U L' U' L U L' U l"],
  [54, "L", "r U2 R' U' R U R' U' R U' r'"],
  [55, "Lines", "R' F R U R U' R2 F' R2 U' R' U R U R'"],
  [56, "Lines", "r' U' r U' R' U R U' R' U R r' U r"],
  [57, "Corners", "R U R' U' M' U R U' r'"],
];

const OLL_CASES: RawCase[] = FULL_OLL_CATALOG.map(([ollNumber, group, algorithm]) => {
  const legacy = LEGACY_OLL_BY_NUMBER[ollNumber];
  if (legacy) {
    return { ...legacy, mode: "OLL", ollNumber, note: `OLL ${ollNumber} · ${legacy.note}` };
  }
  return {
    id: `oll-${String(ollNumber).padStart(2, "0")}`,
    mode: "OLL",
    name: `OLL ${String(ollNumber).padStart(2, "0")} · ${group}`,
    algorithm,
    note: `Full OLL · ${group}`,
    ollNumber,
  };
});

const PLL_CASES: RawCase[] = [
  { id: "pll-t", mode: "PLL", name: "T-Perm", algorithm: "R U R' U' R' F R2 U' R' U' R U R' F'", note: "Corner and edge swap" },
  { id: "pll-jb", mode: "PLL", name: "Jb-Perm", algorithm: "R U R' F' R U R' U' R' F R2 U' R' U'", note: "Corner and edge swap" },
  { id: "pll-ua", mode: "PLL", name: "Ua-Perm", algorithm: "R U' R U R U R U' R' U' R2", note: "Cycle of three edges" },
  { id: "pll-ub", mode: "PLL", name: "Ub-Perm", algorithm: "R2 U R U R' U' R' U' R' U R'", note: "Cycle of three edges in the opposite direction" },
  { id: "pll-h", mode: "PLL", name: "H-Perm", algorithm: "M2 U M2 U2 M2 U M2", note: "Swap of two opposite edges" },
  { id: "pll-z", mode: "PLL", name: "Z-Perm", algorithm: "M2 U M2 U M' U2 M2 U2 M' U2", note: "Swap of two adjacent edges" },
  { id: "pll-y", mode: "PLL", name: "Y-Perm", algorithm: "F R U' R' U' R U R' F' R U R' U' R' F R F'", note: "Corner and edge swap" },
  { id: "pll-aa", mode: "PLL", name: "Aa-Perm", algorithm: "x R' U R' D2 R U' R' D2 R2 x'", note: "Cycle of three corners" },
  { id: "pll-ab", mode: "PLL", name: "Ab-Perm", algorithm: "x R2 D2 R U R' D2 R U' R x'", note: "Cycle of three corners in the opposite direction" },
  { id: "pll-e", mode: "PLL", name: "E-Perm", algorithm: "x' R U' R' D R U R' D' R U R' D R U' R' D' x", note: "Diagonal swap of four corners" },
  { id: "pll-f", mode: "PLL", name: "F-Perm", algorithm: "R' U' F' R U R' U' R' F R2 U' R' U' R U R' U R", note: "Corner and edge swap" },
  { id: "pll-ga", mode: "PLL", name: "Ga-Perm", algorithm: "R2 U R' U R' U' R U' R2 U' D R' U R D'", note: "G-perm · corner and edge cycle" },
  { id: "pll-gb", mode: "PLL", name: "Gb-Perm", algorithm: "R' U' R U D' R2 U R' U R U' R U' R2 D", note: "G-perm · corner and edge cycle" },
  { id: "pll-gc", mode: "PLL", name: "Gc-Perm", algorithm: "R2 U' R U' R U R' U R2 U D' R U' R' D", note: "G-perm · corner and edge cycle" },
  { id: "pll-gd", mode: "PLL", name: "Gd-Perm", algorithm: "R U R' U' D R2 U' R U' R' U R' U R2 D'", note: "G-perm · corner and edge cycle" },
  { id: "pll-ja", mode: "PLL", name: "Ja-Perm", algorithm: "x R2 F R F' R U2 r' U r U2 x'", note: "Corner and edge swap" },
  { id: "pll-na", mode: "PLL", name: "Na-Perm", algorithm: "R U R' U R U R' F' R U R' U' R' F R2 U' R' U2 R U' R'", note: "Diagonal corner swap" },
  { id: "pll-nb", mode: "PLL", name: "Nb-Perm", algorithm: "R' U R U' R' F' U' F R U R' F R' F' R U' R", note: "Diagonal corner swap" },
  { id: "pll-ra", mode: "PLL", name: "Ra-Perm", algorithm: "R U' R' U' R U R D R' U' R D' R' U2 R'", note: "Corner and edge swap" },
  { id: "pll-rb", mode: "PLL", name: "Rb-Perm", algorithm: "R2 F R U R U' R' F' R U2 R' U2 R", note: "Corner and edge swap" },
  { id: "pll-v", mode: "PLL", name: "V-Perm", algorithm: "R' U R' U' R D' R' D R' U D' R2 U' R2 D R2", note: "Diagonal corner swap" },
];

const RAW_CASES: RawCase[] = [...OLL_CASES, ...PLL_CASES];

let libraryPromise: Promise<TrainerCase[]> | null = null;

function uLayerPositions() {
  const solved = currentPuzzle!.defaultPattern();
  const turned = solved.applyMove("U");
  const topCorners = new Set<number>();
  const topEdges = new Set<number>();
  for (let i = 0; i < 8; i++) {
    if (turned.patternData.CORNERS.pieces[i] !== i) topCorners.add(i);
  }
  for (let i = 0; i < 12; i++) {
    if (turned.patternData.EDGES.pieces[i] !== i) topEdges.add(i);
  }
  return { topCorners, topEdges };
}

// The correction here only normalizes the cube's physical x/y/z rotations.
// 24 orientations are tried until the center colors face the same way as the solved reference cube.
export function normalizeTrainerOrientation(state: KPattern): KPattern {
  const c = state.patternData.CENTERS.pieces;
  if (c.every((piece, i) => piece === i)) return state;
  for (const xz of ["", "x", "x2", "x'", "z", "z'"]) {
    for (const y of ["", "y", "y2", "y'"]) {
      const moves = [xz, y].filter(Boolean).join(" ");
      const candidate = moves ? state.applyAlg(Alg.fromString(moves)) : state;
      if (candidate.patternData.CENTERS.pieces.every((piece, i) => piece === i)) {
        return candidate;
      }
    }
  }
  return state;
}

let currentPuzzle: Awaited<ReturnType<typeof cube3x3x3.kpuzzle>> | null = null;
let topPositions: ReturnType<typeof uLayerPositions> | null = null;

export async function getTrainerPuzzle() {
  if (!currentPuzzle) currentPuzzle = await cube3x3x3.kpuzzle();
  if (!topPositions) topPositions = uLayerPositions();
  return currentPuzzle;
}

function isF2LSolved(state: KPattern) {
  if (!topPositions) return false;
  const { topCorners, topEdges } = topPositions;
  const { CORNERS: cp, EDGES: ep } = state.patternData;
  for (let i = 0; i < 8; i++) {
    if (topCorners.has(i)) continue;
    if (cp.pieces[i] !== i || cp.orientation[i] !== 0) return false;
  }
  for (let i = 0; i < 12; i++) {
    if (topEdges.has(i)) continue;
    if (ep.pieces[i] !== i || ep.orientation[i] !== 0) return false;
  }
  return true;
}

function isUpperLayerOriented(state: KPattern) {
  if (!topPositions) return false;
  const { topCorners, topEdges } = topPositions;
  const { CORNERS: cp, EDGES: ep } = state.patternData;
  return [...topCorners].every((i) => cp.orientation[i] === 0) &&
    [...topEdges].every((i) => ep.orientation[i] === 0);
}

function isSolved(state: KPattern): boolean {
  return state.experimentalIsSolved({
    ignorePuzzleOrientation: true,
    ignoreCenterOrientation: true,
  });
}

export function trainerGoalMet(state: KPattern, mode: TrainerMode): boolean {
  const normalized = normalizeTrainerOrientation(state);
  if (mode === "PLL") return isSolved(normalized);
  return isF2LSolved(normalized) && isUpperLayerOriented(normalized);
}

async function buildLibrary() {
  const puzzle = await getTrainerPuzzle();
  const solved = puzzle.defaultPattern();
  const accepted: TrainerCase[] = [];
  for (const raw of RAW_CASES) {
    try {
      const alg = Alg.fromString(raw.algorithm);
      const setup = alg.invert().toString();
      const pattern = solved.applyAlg(Alg.fromString(setup));
      const after = pattern.applyAlg(alg);
      if (!isF2LSolved(normalizeTrainerOrientation(pattern))) continue;
      if (!isSolved(after)) continue;
      if (isSolved(pattern)) continue;
      const upperOriented = isUpperLayerOriented(normalizeTrainerOrientation(pattern));
      if (raw.mode === "PLL" && !upperOriented) continue;
      if (raw.mode === "OLL" && upperOriented) continue;
      accepted.push({ ...raw, setup });
    } catch (error) {
      console.warn("Trainer case validation failed:", raw.id, error);
    }
  }
  return accepted;
}

export function loadTrainerCases(): Promise<TrainerCase[]> {
  if (!libraryPromise) libraryPromise = buildLibrary();
  return libraryPromise;
}

export interface TrainerAttempt {
  id: string;
  caseId: string;
  mode: TrainerMode;
  createdAt: number;
  durationMs: number;
  htm: number;
  crossColor?: TrainerCrossColor; // Absent in V1 records: backward compatible.
}

export const TRAINER_STORAGE_KEY = "rubiks_ai_coach_trainer_v1";

export function readTrainerAttempts(): TrainerAttempt[] {
  if (typeof window === "undefined") return [];
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(TRAINER_STORAGE_KEY) || "[]");
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((x): x is TrainerAttempt =>
      !!x && typeof x === "object" &&
      typeof x.id === "string" && typeof x.caseId === "string" &&
      (x.mode === "OLL" || x.mode === "PLL") &&
      Number.isFinite(x.durationMs) && x.durationMs >= 0 &&
      Number.isFinite(x.createdAt) && Number.isFinite(x.htm)
    ).slice(-5000);
  } catch {
    return [];
  }
}

export function saveTrainerAttempt(attempt: TrainerAttempt): TrainerAttempt[] {
  const attempts = [...readTrainerAttempts(), attempt].slice(-5000);
  try { localStorage.setItem(TRAINER_STORAGE_KEY, JSON.stringify(attempts)); }
  catch { /* Private mode / storage may be full; the in-memory measurement is still shown */ }
  return attempts;
}
