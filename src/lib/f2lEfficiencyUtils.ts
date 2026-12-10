/** F2L Lab - pure helpers independent of the UI. */
export const QUARTER_TURN_RE = /^([URFDLBMESurfdlbxyz])([2']?)$/;

export function normalizedTurnCount(move: string): number | null {
  const match = move.match(QUARTER_TURN_RE);
  return match ? (match[2] === "2" ? 2 : match[2] === "'" ? -1 : 1) : null;
}

export function isRotation(move: string): boolean {
  return /^[xyz](2|')?$/.test(move);
}

export function countHTM(moves: readonly string[]): number {
  return moves.filter((m) => !isRotation(m)).length;
}

/** Only merges consecutive turns of the same face. Does not change other moves. */
export function simplifyAdjacent(moves: readonly string[]): string[] {
  const out: string[] = [];
  for (const move of moves) {
    const n = normalizedTurnCount(move);
    if (n === null) {
      out.push(move);
      continue;
    }
    const prev = out.at(-1);
    const pn = prev ? normalizedTurnCount(prev) : null;
    if (prev && pn !== null && prev[0] === move[0]) {
      out.pop();
      const sum = ((pn + n) % 4 + 4) % 4;
      if (sum !== 0) out.push(`${move[0]}${sum === 2 ? "2" : sum === 3 ? "'" : ""}`);
    } else {
      out.push(move);
    }
  }
  return out;
}

export function safeStepRange(start: number, end: number, max: number): boolean {
  return Number.isInteger(start) && Number.isInteger(end) && start >= 0 && end <= max && end > start;
}
