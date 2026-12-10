import { F2L_LIBRARY_DATA } from "@/lib/f2lAlgData";
import { ROTATIONS, mapMoves } from "@/lib/f2lFrame";
import { simplifyAdjacent } from "@/lib/f2lEfficiencyUtils";
import type { Face } from "@/lib/cubeSlots";

/**
 * Adapts the F2L algorithm library (f2lAlgData.ts) to a specific cube state.
 * The algorithms are written in the frame "Cross on D, target slot FR/FL/BL/BR". For each slot this finds
 * the rotation that carries the library frame to the analysis frame (cross face + target slot), converts the algorithm
 * to rotation-free moves and tries it with 4 pre-U adjustments (-, U, U', U2). No candidate is verified here;
 * the caller must verify every candidate on the real cube state (f2lEfficiency does this).
 */

export type LibSlot = "fr" | "fl" | "bl" | "br";
export interface LibraryCandidate {
  moves: string[];
  /** e.g. "F2L 12" or "AF2L 4 / AF2L 6" */
  caseName: string;
  subset: string;
  advanced: boolean;
  slot: LibSlot;
}

const LIB_SLOT_SIDES: Record<LibSlot, [Face, Face]> = { fr: ["F", "R"], fl: ["F", "L"], bl: ["B", "L"], br: ["B", "R"] };
const AUF = [[], ["U"], ["U'"], ["U2"]] as const;
const SLOTS = Object.keys(LIB_SLOT_SIDES) as LibSlot[];

/** The rotation that maps the library frame's D face to `crossFace` and slot `libSlot` to the `targetSides` slot (a single one, or none). */
export function findFrameRotation(crossFace: Face, targetSides: readonly Face[], libSlot: LibSlot) {
  const wanted = new Set(targetSides);
  const [a, b] = LIB_SLOT_SIDES[libSlot];
  return ROTATIONS.find((rho) => rho.D === crossFace && wanted.has(rho[a]) && wanted.has(rho[b]) && rho[a] !== rho[b]) ?? null;
}

const byLibSlot = new Map<LibSlot, typeof F2L_LIBRARY_DATA[number][]>();
for (const entry of F2L_LIBRARY_DATA) {
  const list = byLibSlot.get(entry[1]) ?? [];
  list.push(entry);
  byLibSlot.set(entry[1], list);
}

/** Total number of cases and algorithms in the library (for UI/tests). */
export const F2L_LIBRARY_STATS = {
  cases: F2L_LIBRARY_DATA.length,
  algorithms: F2L_LIBRARY_DATA.reduce((n, e) => n + e[5].length, 0),
  basicCases: F2L_LIBRARY_DATA.filter((e) => e[0] === "b").length,
  advancedCases: F2L_LIBRARY_DATA.filter((e) => e[0] === "a").length,
};

const isTurn = (m: string) => !/^[xyz]/.test(m);

/**
 * All library algorithms for the target slot, converted to the analysis frame, as a deduplicated candidate list
 * (with at most `maxHtm` moves). If several entries produce the same move sequence, the first case name is kept.
 */
export function libraryCandidates(crossFace: Face, targetSides: readonly Face[], maxHtm: number): LibraryCandidate[] {
  const seen = new Map<string, LibraryCandidate>();
  for (const slot of SLOTS) {
    const rho = findFrameRotation(crossFace, targetSides, slot);
    if (!rho) continue;
    for (const [kind, , , name, subset, algs] of byLibSlot.get(slot) ?? []) {
      for (const alg of algs) {
        const tokens = alg.split(/\s+/).filter(Boolean);
        for (const pre of AUF) {
          const mapped = mapMoves([...pre, ...tokens], rho);
          if (!mapped) continue;
          const moves = simplifyAdjacent(mapped);
          if (!moves.length || moves.filter(isTurn).length > maxHtm) continue;
          const key = moves.join(" ");
          if (!seen.has(key)) seen.set(key, { moves, caseName: name, subset, advanced: kind === "a", slot });
        }
      }
    }
  }
  return [...seen.values()];
}
