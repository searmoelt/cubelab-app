import type { Face } from "@/lib/cubeSlots";

/**
 * Helpers that carry the cube's 24 rotations and move sequences from one frame to another (conjugation).
 * Pure functions; no dependency on cubing.js.
 *
 * All maps are "position maps": FaceMap[p] = the position the content at p ends up at after the rotation.
 */
export type FaceMap = Record<Face, Face>;

const FACES: Face[] = ["U", "D", "L", "R", "F", "B"];
export const IDENTITY: FaceMap = { U: "U", D: "D", L: "L", R: "R", F: "F", B: "B" };

/** x turns like R, y like U, z like F. */
const GENERATORS: Record<"x" | "y" | "z", FaceMap> = {
  x: { F: "U", U: "B", B: "D", D: "F", R: "R", L: "L" },
  y: { F: "L", L: "B", B: "R", R: "F", U: "U", D: "D" },
  z: { U: "R", R: "D", D: "L", L: "U", F: "F", B: "B" },
};

/** First a, then b. */
export function compose(a: FaceMap, b: FaceMap): FaceMap {
  const out = {} as FaceMap;
  for (const f of FACES) out[f] = b[a[f]];
  return out;
}

export function invert(map: FaceMap): FaceMap {
  const out = {} as FaceMap;
  for (const f of FACES) out[map[f]] = f;
  return out;
}

const key = (m: FaceMap) => FACES.map((f) => m[f]).join("");

function buildGroup(): FaceMap[] {
  const seen = new Map<string, FaceMap>([[key(IDENTITY), IDENTITY]]);
  const queue: FaceMap[] = [IDENTITY];
  while (queue.length) {
    const current = queue.pop()!;
    for (const gen of Object.values(GENERATORS)) {
      const next = compose(current, gen);
      if (!seen.has(key(next))) { seen.set(key(next), next); queue.push(next); }
    }
  }
  return [...seen.values()];
}

/** 24 rotations. */
export const ROTATIONS: readonly FaceMap[] = buildGroup();

/** Position map of a rotation token such as "x", "y2", "z'". */
export function rotationTokenMap(token: string): FaceMap | null {
  const m = /^([xyz])(2|')?$/.exec(token);
  if (!m) return null;
  const gen = GENERATORS[m[1] as "x" | "y" | "z"];
  const turns = m[2] === "2" ? 2 : m[2] === "'" ? 3 : 1;
  let out = IDENTITY;
  for (let i = 0; i < turns; i++) out = compose(out, gen);
  return out;
}

/** A slice move that turns like a face, and its direction sign (M: like L, E: like D, S: like F). */
const SLICE_LIKE: Record<Face, [string, 1 | -1]> = {
  L: ["M", 1], R: ["M", -1], D: ["E", 1], U: ["E", -1], F: ["S", 1], B: ["S", -1],
};
const SLICE_AXIS_FACE: Record<string, Face> = { M: "L", E: "D", S: "F" };

function withSuffix(letter: string, direction: 1 | -1, suffix: string): string {
  if (suffix === "2") return `${letter}2`;
  const dir = suffix === "'" ? -direction : direction;
  return dir === 1 ? letter : `${letter}'`;
}

const TOKEN_RE = /^([URFDLBMESurfdlbxyz])(2|')?$/;

/**
 * Carries a move sequence to another frame via the rotation `rho` and drops the rotation tokens:
 * the result is moves applied to fixed faces without turning the cube in hand (same physical result, only the cube's
 * final orientation may differ). Wide (r, u...) and slice (M, E, S) moves are kept.
 * Returns null when there is an unrecognized token.
 */
export function mapMoves(tokens: readonly string[], rho: FaceMap): string[] | null {
  // cur[name] = the original position of the content currently at position `name`
  let cur: FaceMap = { ...IDENTITY };
  const out: string[] = [];
  for (const token of tokens) {
    const m = TOKEN_RE.exec(token);
    if (!m) return null;
    const letter = m[1];
    const suffix = m[2] ?? "";
    const rotation = rotationTokenMap(token);
    if (rotation) {
      const next = {} as FaceMap;
      for (const f of FACES) next[rotation[f]] = cur[f];
      cur = next;
      continue;
    }
    if (letter in SLICE_AXIS_FACE) {
      const face = rho[cur[SLICE_AXIS_FACE[letter]]];
      const [slice, direction] = SLICE_LIKE[face];
      // If the slice turns like that face, its direction is flipped per its own definition; M/E/S are already defined in the L/D/F direction.
      out.push(withSuffix(slice, direction, suffix));
      continue;
    }
    const upper = letter.toUpperCase() as Face;
    const face = rho[cur[upper]];
    out.push(`${letter === upper ? face : face.toLowerCase()}${suffix}`);
  }
  return out;
}

/** The total position map produced by applying `rotationTokens` (e.g. ["x2", "y"]) in order. */
export function composeRotations(rotationTokens: readonly string[]): FaceMap {
  let out = IDENTITY;
  for (const t of rotationTokens) {
    const map = rotationTokenMap(t);
    if (!map) throw new Error(`Not a rotation: ${t}`);
    out = compose(out, map);
  }
  return out;
}
