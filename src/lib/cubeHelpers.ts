import { cube3x3x3 } from "cubing/puzzles";
import { Alg } from "cubing/alg";
import type { KPuzzle, KPattern } from "cubing/kpuzzle";

export function isRotationMove(move: string): boolean {
  return /^[xyz]/.test(move);
}

let cachedKPuzzle: KPuzzle | null = null;
let cachedSolvedPattern: KPattern | null = null;

async function getPuzzleContext() {
  if (!cachedKPuzzle || !cachedSolvedPattern) {
    cachedKPuzzle = await cube3x3x3.kpuzzle();
    cachedSolvedPattern = cachedKPuzzle.defaultPattern();
  }
  return { kpuzzle: cachedKPuzzle, solved: cachedSolvedPattern };
}

export async function checkIsSolved(scramble: string, moves: string[]): Promise<boolean> {
  const { solved } = await getPuzzleContext();
  const fullAlgString = [scramble, ...moves].filter(Boolean).join(" ");
  const state = solved.applyAlg(Alg.fromString(fullAlgString));

  return state.experimentalIsSolved({
    ignorePuzzleOrientation: true,
    ignoreCenterOrientation: true,
  });
}