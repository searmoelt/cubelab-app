import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { Alg } from "cubing/alg";
import { cube3x3x3 } from "cubing/puzzles";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { analyzeCfopSolve } from "../src/lib/cfopAnalyzer.ts";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { F2L_LIBRARY_DATA } from "../src/lib/f2lAlgData.ts";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { F2L_LIBRARY_STATS, findFrameRotation, libraryCandidates } from "../src/lib/f2lAlgLibrary.ts";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { ROTATIONS, mapMoves } from "../src/lib/f2lFrame.ts";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { getFaceConfigs, isCrossSolved, isSlotSolved, normalizeOrientation, ALL_FACES } from "../src/lib/cubeSlots.ts";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { inspectF2lSegment } from "../src/lib/f2lEfficiency.ts";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { buildPairCards, normalizedMovesToRaw, rawStateAt } from "../src/lib/f2lCase.ts";
import type { KPattern } from "cubing/kpuzzle";
import type { Face, SlotDefinition } from "../src/lib/cubeSlots";
import type { MoveRecord, SolveRecord } from "../src/types/solve";

// Real user solve: same data as scripts/testF2lCase.ts.
const src = readFileSync(new URL("./testF2lCase.ts", import.meta.url), "utf8");
const scramble = /const scramble = "([^"]+)"/.exec(src)![1];
const solveAlg = /const solveAlg =\s*\n?\s*"([^"]+)"/.exec(src)![1];
const moves: MoveRecord[] = solveAlg.split(" ").map((move, index) => ({
  index, move, timestampMs: (index + 1) * 200, deltaMs: 200, isRotation: /^[xyz]/.test(move),
}));

/**
 * The start state solved by the `tokens` algorithm (wide/slice moves may have rotated the cube): a state with centers in
 * their home positions that yields a solved cube when applied literally and normalized. Rotate the solved cube first
 * and apply the inverse of the algorithm; the single rotation that ends with centers at home is chosen.
 */
function caseState(solved: KPattern, tokens: string[]): KPattern {
  const inv = Alg.fromString(tokens.join(" ")).invert();
  for (const xz of ["", "x", "x2", "x'", "z", "z'"]) {
    for (const y of ["", "y", "y2", "y'"]) {
      const pre = [xz, y].filter(Boolean).join(" ");
      const state = (pre ? solved.applyAlg(Alg.fromString(pre)) : solved).applyAlg(inv);
      if (state.patternData.CENTERS.pieces.every((c: number, i: number) => c === i)) return state;
    }
  }
  throw new Error("Could not set up the case state: " + tokens.join(" "));
}

async function run() {
  const kpuzzle = await cube3x3x3.kpuzzle();
  const solved = kpuzzle.defaultPattern();

  // 1. Library size: 41 basic cases x 4 slots
  assert.equal(F2L_LIBRARY_STATS.basicCases, 164);
  assert.equal(F2L_LIBRARY_STATS.advancedCases, 136);
  assert.equal(F2L_LIBRARY_STATS.algorithms, 1282);
  assert.equal(ROTATIONS.length, 24);
  console.log(`✔ 1. Library: ${F2L_LIBRARY_STATS.basicCases / 4} basic cases x 4 slots, ${F2L_LIBRARY_STATS.advancedCases} advanced cases, ${F2L_LIBRARY_STATS.algorithms} algorithms`);

  // 2. Every basic algorithm solves Cross + 4 slots in its own case (Cross D, standard frame)
  const cfgD = getFaceConfigs(kpuzzle).D;
  const allSlotsSolved = (s: KPattern) => cfgD.slots.every((x: SlotDefinition) => isSlotSolved(s, x));
  let basicChecked = 0;
  for (const [kind, , id, , , algs] of F2L_LIBRARY_DATA) {
    if (kind !== "b") continue;
    const base = solved.applyAlg(Alg.fromString(algs[0]).invert());
    for (const alg of algs) {
      const end = normalizeOrientation(base.applyAlg(Alg.fromString(alg)));
      assert(isCrossSolved(end, cfgD) && allSlotsSolved(end), `${id}: "${alg}" does not solve its own case`);
      basicChecked++;
    }
  }
  console.log(`✔ 2. ${basicChecked} basic algorithms solve their own case`);

  // 3. Frame transfer: 6 Cross faces x 4 target slots x 4 library slots. In the state set up with the inverse of the transferred algorithm,
  //    Cross must be solved and only the target slot open; after the transferred algorithm everything is solved.
  let mapped = 0;
  const configs = getFaceConfigs(kpuzzle);
  for (const face of ALL_FACES as Face[]) {
    const cfg = configs[face];
    for (const target of cfg.slots) {
      for (const libSlot of ["fr", "fl", "bl", "br"] as const) {
        const rho = findFrameRotation(face, target.sideFaces, libSlot);
        assert(rho, `${face}/${target.slotId}/${libSlot}: no rotation found`);
        for (const [kind, slot, id, , , algs] of F2L_LIBRARY_DATA) {
          if (kind !== "b" || slot !== libSlot) continue;
          for (const alg of algs) {
            const tokens = mapMoves(alg.split(" "), rho);
            assert(tokens, `${id}: could not be translated`);
            assert(tokens.every((t: string) => !/^[xyz]/.test(t)), "the translation must not contain rotations");
            const state = caseState(solved, tokens);
            assert(isCrossSolved(state, cfg), `${face}/${target.slotId}/${id}: Cross is broken`);
            const open = cfg.slots.filter((s: SlotDefinition) => !isSlotSolved(state, s));
            assert(open.length === 1 && open[0].slotId === target.slotId, `${face}/${target.slotId}/${libSlot}/${id}: wrong slot open (${open.map((o: { slotId: string }) => o.slotId)})`);
            mapped++;
          }
        }
      }
    }
  }
  console.log(`✔ 3. Frame transfer is correct (${mapped} algorithms, 6 Cross faces x 4 slots)`);

  // 4. libraryCandidates: limit, rotation-free, no duplicates
  const cands = libraryCandidates("U", ["F", "R"], 9);
  assert(cands.length > 300, `fewer candidates than expected: ${cands.length}`);
  assert(cands.every((c: { moves: string[] }) => c.moves.filter((m) => !/^[xyz]/.test(m)).length <= 9 && c.moves.every((m) => !/^[xyz]/.test(m))));
  assert.equal(new Set(cands.map((c: { moves: string[] }) => c.moves.join(" "))).size, cands.length);
  console.log(`✔ 4. libraryCandidates: ${cands.length} unique candidates (<= 9 moves, rotation-free)`);

  // 5. Normalized -> raw translation for sequences with wide/slice moves (at various start orientations)
  const rawMoves = moves.map((m) => m.move);
  let seed = 777;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const pool = ["U", "D", "R", "L", "F", "B", "r", "l", "u", "d", "f", "b", "M", "E", "S"];
  const mods = ["", "'", "2"];
  let translated = 0;
  for (let step = 0; step <= rawMoves.length; step += 4) {
    const rawStart = rawStateAt(kpuzzle, scramble, rawMoves, step);
    const seq = Array.from({ length: 9 }, () => pool[Math.floor(rnd() * pool.length)] + mods[Math.floor(rnd() * 3)]);
    const raw = normalizedMovesToRaw(rawStart, seq);
    assert(raw && raw.length === seq.length, `wide/slice translation failed (step ${step}): ${seq.join(" ")}`);
    const a = normalizeOrientation(rawStart.applyAlg(Alg.fromString(raw.join(" "))));
    const b = normalizeOrientation(normalizeOrientation(rawStart).applyAlg(Alg.fromString(seq.join(" "))));
    assert(a.isIdentical(b));
    translated++;
  }
  console.log(`✔ 5. Sequences with wide/slice moves are translated correctly to the raw frame (${translated} starts)`);

  // 6. The F2L Lab engine produces library candidates on a real solve and all are verified
  const cfop = await analyzeCfopSolve(scramble, moves, moves.at(-1)!.timestampMs);
  assert(cfop);
  const record = { id: "t", createdAt: 0, scramble, durationMs: 1, moves, htmCount: 0, tps: 0, maxPauseMs: 0, pauseCount: 0, cfop } as unknown as SolveRecord;
  let named = 0, total = 0;
  for (const card of await buildPairCards(record)) {
    const res = await inspectF2lSegment(record, card.startStep, card.endStep, card.slotId);
    assert(res.ok);
    assert(res.generatedCount > 1500, "must be added to the candidate pool from the library");
    for (const c of res.candidates) { total++; if (c.caseName) named++; }
  }
  assert(named >= 1, "at least one candidate must have a case name (library)");
  console.log(`✔ 6. Lab engine: ${total} candidates, ${named} of them named library algorithms`);

  console.log("\nAll F2L library tests passed!");
}
run().catch((e) => { console.error("Test error:", e); process.exit(1); });
