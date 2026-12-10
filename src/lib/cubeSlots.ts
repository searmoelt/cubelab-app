import { Alg } from "cubing/alg";
import type { KPattern, KPuzzle } from "cubing/kpuzzle";

/**
 * Shared cube logic for the CFOP/F2L analyses. cfopAnalyzer, autoF2lCoach and f2lEfficiency
 * use the same slot map, the same orientation normalization and the same "is it solved" checks
 * from here, so when one is fixed the others do not fall behind.
 *
 * Deliberately no DOM, React or "@/..." alias: the Node test runner can run it directly.
 */

export type Face = "U" | "L" | "F" | "R" | "B" | "D";

export const ALL_FACES: Face[] = ["U", "L", "F", "R", "B", "D"];

export const OPPOSITE_FACE: Record<Face, Face> = {
  U: "D",
  D: "U",
  F: "B",
  B: "F",
  L: "R",
  R: "L",
};

export interface SlotDefinition {
  slotId: string;
  corner: number;
  edge: number;
  sideFaces: [Face, Face];
}

export interface FaceConfig {
  crossFace: Face;
  llFace: Face;
  crossEdges: number[];
  slots: SlotDefinition[];
  lastLayerCorners: number[];
  lastLayerEdges: number[];
}

let cachedFaceConfigs: Record<Face, FaceConfig> | null = null;

// Dynamically generates the real piece indices and (corner, edge) slots of each face from the cubing.js kpuzzle
export function getFaceConfigs(kpuzzle: KPuzzle): Record<Face, FaceConfig> {
  if (cachedFaceConfigs) return cachedFaceConfigs;

  const solved = kpuzzle.defaultPattern();
  const faceCorners: Record<Face, Set<number>> = {
    U: new Set(), L: new Set(), F: new Set(), R: new Set(), B: new Set(), D: new Set(),
  };
  const faceEdges: Record<Face, Set<number>> = {
    U: new Set(), L: new Set(), F: new Set(), R: new Set(), B: new Set(), D: new Set(),
  };

  for (const face of ALL_FACES) {
    const moved = solved.applyMove(face);
    const cp = moved.patternData.CORNERS.pieces;
    const ep = moved.patternData.EDGES.pieces;
    for (let i = 0; i < cp.length; i++) {
      if (cp[i] !== i) faceCorners[face].add(i);
    }
    for (let i = 0; i < ep.length; i++) {
      if (ep[i] !== i) faceEdges[face].add(i);
    }
  }

  const configs = {} as Record<Face, FaceConfig>;

  for (const crossFace of ALL_FACES) {
    const llFace = OPPOSITE_FACE[crossFace];
    const sideFaces = ALL_FACES.filter((f) => f !== crossFace && f !== llFace);

    const crossEdges = Array.from(faceEdges[crossFace]).sort((a, b) => a - b);
    const lastLayerCorners = Array.from(faceCorners[llFace]).sort((a, b) => a - b);
    const lastLayerEdges = Array.from(faceEdges[llFace]).sort((a, b) => a - b);

    // Middle-layer edges: the 4 edges that are on neither crossFace nor llFace
    const middleEdges: number[] = [];
    for (let e = 0; e < 12; e++) {
      if (!faceEdges[crossFace].has(e) && !faceEdges[llFace].has(e)) {
        middleEdges.push(e);
      }
    }

    const crossCorners = Array.from(faceCorners[crossFace]);
    const slots: SlotDefinition[] = [];

    for (const edge of middleEdges) {
      const sharedSides = sideFaces.filter((sf) => faceEdges[sf].has(edge));
      if (sharedSides.length !== 2) continue;
      const [s1, s2] = sharedSides as [Face, Face];

      const matchingCorner = crossCorners.find(
        (c) => faceCorners[s1].has(c) && faceCorners[s2].has(c)
      );

      if (matchingCorner !== undefined) {
        slots.push({
          slotId: `${s1}${s2}`,
          corner: matchingCorner,
          edge,
          sideFaces: [s1, s2],
        });
      }
    }

    configs[crossFace] = {
      crossFace,
      llFace,
      crossEdges,
      slots,
      lastLayerCorners,
      lastLayerEdges,
    };
  }

  cachedFaceConfigs = configs;
  return configs;
}

const orientationAlgCache = new Map<string, string>();

/**
 * Rotates the cube so the centers are at their home positions (x/y/z moves do not break the analysis).
 * strict=true: throws if it cannot be normalized; false: returns the state unchanged.
 */
export function normalizeOrientation(state: KPattern, strict = false): KPattern {
  const centerKey = state.patternData.CENTERS.pieces.join(",");
  if (centerKey === "0,1,2,3,4,5") return state;

  const cached = orientationAlgCache.get(centerKey);
  if (cached !== undefined) return cached ? state.applyAlg(Alg.fromString(cached)) : state;

  for (const xz of ["", "x", "x2", "x'", "z", "z'"]) {
    for (const y of ["", "y", "y2", "y'"]) {
      const algStr = [xz, y].filter(Boolean).join(" ");
      const cand = algStr ? state.applyAlg(Alg.fromString(algStr)) : state;
      if (cand.patternData.CENTERS.pieces.every((c, i) => c === i)) {
        orientationAlgCache.set(centerKey, algStr);
        return cand;
      }
    }
  }

  if (strict) throw new Error("Cube orientation could not be normalized.");
  return state;
}

export function isEdgeSolved(state: KPattern, edgeIdx: number): boolean {
  return state.patternData.EDGES.pieces[edgeIdx] === edgeIdx && state.patternData.EDGES.orientation[edgeIdx] === 0;
}

export function isCornerSolved(state: KPattern, cornerIdx: number): boolean {
  return state.patternData.CORNERS.pieces[cornerIdx] === cornerIdx && state.patternData.CORNERS.orientation[cornerIdx] === 0;
}

export function isSlotSolved(state: KPattern, slot: { corner: number; edge: number }): boolean {
  return isCornerSolved(state, slot.corner) && isEdgeSolved(state, slot.edge);
}

export function isCrossSolved(state: KPattern, cfg: { crossEdges: number[] }): boolean {
  return cfg.crossEdges.every((e) => isEdgeSolved(state, e));
}

// Corner and edge positions in each face layer (computed once per kpuzzle)
type LayerSets = Record<Face, { corners: Set<number>; edges: Set<number> }>;
const layerSetsCache = new WeakMap<KPuzzle, LayerSets>();

function getLayerSets(kpuzzle: KPuzzle): LayerSets {
  const cached = layerSetsCache.get(kpuzzle);
  if (cached) return cached;
  const solved = kpuzzle.defaultPattern();
  const sets = {} as LayerSets;
  for (const face of ALL_FACES) {
    const moved = solved.applyMove(face);
    const corners = new Set<number>();
    const edges = new Set<number>();
    moved.patternData.CORNERS.pieces.forEach((p, i) => { if (p !== i) corners.add(i); });
    moved.patternData.EDGES.pieces.forEach((p, i) => { if (p !== i) edges.add(i); });
    sets[face] = { corners, edges };
  }
  layerSetsCache.set(kpuzzle, sets);
  return sets;
}

/**
 * The slot was solved at states[prevRunEnd] and solved again at states[nextRunStart]. If in all the states
 * in between neither the corner NOR the edge ever left the layer of the same face, the pair was only moved by
 * turns of that face (e.g. F' ... F2 ... F', R' ... R, L U2 L') and returned to where it started:
 * this is a TEMPORARY disturbance caused while another slot was being inserted. If the pair left the layer
 * (e.g. taken to the top layer with R U R'), it was really removed and reinserted.
 * The number of touches is not considered: R ... R' with 2 touches and F' ... F2 ... F' with 3 touches are both temporary.
 *
 * states[i] is the state AFTER move i (orientation normalized).
 */
export function isTemporaryDisturbance(
  states: readonly KPattern[],
  slot: { corner: number; edge: number },
  prevRunEnd: number,
  nextRunStart: number
): boolean {
  const layers = getLayerSets(states[prevRunEnd].kpuzzle);
  return ALL_FACES.some((face) => {
    const { corners, edges } = layers[face];
    for (let m = prevRunEnd; m <= nextRunStart; m++) {
      const cPos = states[m].patternData.CORNERS.pieces.indexOf(slot.corner);
      const ePos = states[m].patternData.EDGES.pieces.indexOf(slot.edge);
      if (!corners.has(cPos) || !edges.has(ePos)) return false;
    }
    return true;
  });
}
