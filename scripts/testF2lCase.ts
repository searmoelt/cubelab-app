import assert from "node:assert/strict";
import { Alg } from "cubing/alg";
import { cube3x3x3 } from "cubing/puzzles";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { analyzeCfopSolve } from "../src/lib/cfopAnalyzer.ts";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { normalizeOrientation } from "../src/lib/cubeSlots.ts";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { inspectF2lSegment } from "../src/lib/f2lEfficiency.ts";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { coachSlotId } from "../src/lib/autoF2lCoach.ts";
import {
  buildCaseSetup, buildHighlightMask, buildPairCards, goalReached, htmOf, invertMove,
  normalizedMovesToRaw, rawStateAt,
  // @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
} from "../src/lib/f2lCase.ts";
import type { MoveRecord, SolveRecord } from "../src/types/solve";

// Real user solve (same as test 18): inspection rotations at the end of the scramble, y/z rotations in the solve.
const scramble = "R' L' B2 F D F U2 D2 R D2 F2 U' F' U' B2 F' R2 F U2 D' y' z z y y y' y' y y' x y' z y y y y' y y'";
const solveAlg =
  "U' B' B' U U L L R U F F y y' y' y' U U y' U y L' U' L y' U' U' R' F R U y' U y' y' R U U' U' R' U U R U' R' y U' U' R U' R' U y L' U' L U' U' U' R' F R F' R U' R' U' U' r' U' R U' R' U U r U y' y' R U R' D U' R R U' R U' R' U R' U R' R' U' D'";
const moves: MoveRecord[] = solveAlg.split(" ").map((move, index) => ({
  index, move, timestampMs: (index + 1) * 200, deltaMs: 200, isRotation: /^[xyz]/.test(move),
}));

async function run() {
  const kpuzzle = await cube3x3x3.kpuzzle();
  const cfop = await analyzeCfopSolve(scramble, moves, moves.at(-1)!.timestampMs);
  assert(cfop && cfop.crossColor === "White");
  const record: SolveRecord = {
    id: "t", createdAt: 0, scramble, durationMs: moves.at(-1)!.timestampMs, moves, htmCount: htmOf(moves.map((m) => m.move)),
    tps: 0, maxPauseMs: 0, pauseCount: 0, cfop,
  };
  const rawMoves = moves.map((m) => m.move);

  // 1. Pair cards: ordered, adjacent, same numbers as Replay
  const cards = await buildPairCards(record);
  assert.deepEqual(cards.map((c: { slotId: string }) => c.slotId), ["LF", "LB", "RB"]);
  const crossStep = moves.filter((m) => m.timestampMs <= cfop.cross!.endMs).length;
  assert.equal(cards[0].startStep, crossStep, "the first pair starts when Cross ends");
  assert.equal(cards[1].startStep, cards[0].endStep);
  assert.equal(cards[2].startStep, cards[1].endStep);
  assert.deepEqual(cards.map((c: { number: number }) => c.number), [2, 3, 4], "the X-Cross slot is number 1, cards are 2-4");
  assert(cards.every((c: { htm: number; disabledReason?: string }) => c.htm > 0 && !c.disabledReason));
  console.log("✔ 1. Pair cards", cards.map((c) => `${c.slotId}:${c.startStep}-${c.endStep}(${c.htm})`).join(" "));

  // 2. Normalized -> raw translation: random face-move sequences at every start step must give the same normalized state
  let seed = 12345;
  const rnd = () => (seed = (seed * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff;
  const faces = ["U", "D", "R", "L", "F", "B"], mods = ["", "'", "2"];
  let checked = 0, rotated = 0;
  for (let step = 0; step <= rawMoves.length; step += 3) {
    const rawStart = rawStateAt(kpuzzle, scramble, rawMoves, step);
    const norm = normalizeOrientation(rawStart);
    if (!norm.isIdentical(rawStart)) rotated++;
    const alt = Array.from({ length: 7 }, () => faces[Math.floor(rnd() * 6)] + mods[Math.floor(rnd() * 3)]);
    const raw = normalizedMovesToRaw(rawStart, alt);
    assert(raw && raw.length === alt.length, `translation failed (step ${step})`);
    assert(raw.every((m: string) => !/^[xyz]/.test(m)), "the translation must not contain rotations");
    const viaRaw = normalizeOrientation(rawStart.applyAlg(Alg.fromString(raw.join(" "))));
    const viaNorm = normalizeOrientation(norm.applyAlg(Alg.fromString(alt.join(" "))));
    assert(viaRaw.isIdentical(viaNorm), `the raw translation does not give the normalized result (step ${step})`);
    checked++;
  }
  assert(rotated > 5, "the test must also include rotated start states");
  console.log(`✔ 2. Normalized→raw translation is correct (${checked} starts, ${rotated} with a rotated cube)`);

  // 3. Case setup: the user's own moves really reach the goal, and the start does not
  for (const card of cards) {
    const setup = await buildCaseSetup(record, card.startStep, (s: { slotId: string }) => s.slotId === card.slotId);
    assert.equal(setup.face, "U");
    assert(!goalReached(setup.rawStart, setup), `${card.slotId}: the goal must not be solved at the start`);
    const finished = rawStateAt(kpuzzle, scramble, rawMoves, card.endStep);
    assert(goalReached(finished, setup), `${card.slotId}: the user's moves must reach the goal`);
    assert.equal(setup.setupAlg.split(" ").length, scramble.split(" ").length + card.startStep);
  }
  console.log("✔ 3. Case setup and goal check");

  // 4. Highlight mask
  {
    const setup = await buildCaseSetup(record, cards[1].startStep, (s: { slotId: string }) => s.slotId === cards[1].slotId);
    const mask: string = buildHighlightMask(setup);
    const m = /^EDGES:([-D]{12}),CORNERS:([-D]{8}),CENTERS:(-{6})$/.exec(mask);
    assert(m, `mask format: ${mask}`);
    const regE = [...m[1]].filter((c) => c === "-").length;
    const regC = [...m[2]].filter((c) => c === "-").length;
    assert.equal(regC, 1 + setup.protectedSlots.length);
    assert.equal(regE, 4 + 1 + setup.protectedSlots.length - setup.protectedSlots.filter((p) => setup.cfg.crossEdges.includes(p.edge)).length - (setup.cfg.crossEdges.includes(setup.target.edge) ? 1 : 0));
    assert.equal(m[1][setup.target.edge], "-");
    assert.equal(m[2][setup.target.corner], "-");
    console.log("✔ 4. Highlight mask:", mask);
  }

  // 5. Lab candidates on a real solve: if a candidate is found, translating it to the raw frame and applying it must reach the goal
  let labOk = 0, candidatesChecked = 0;
  for (const card of cards) {
    const res = await inspectF2lSegment(record, card.startStep, card.endStep, card.slotId);
    if (!res.ok) continue;
    labOk++;
    const setup = await buildCaseSetup(record, card.startStep, (s: { slotId: string }) => s.slotId === card.slotId);
    for (const cand of res.candidates) {
      const raw = normalizedMovesToRaw(setup.rawStart, cand.moves);
      assert(raw, "candidate could not be translated");
      const end = setup.rawStart.applyAlg(Alg.fromString(raw.join(" ")));
      assert(goalReached(end, setup), `${card.slotId}: the translated candidate must reach the goal (${cand.algorithm})`);
      candidatesChecked++;
    }
  }
  assert(labOk >= 1, "Lab must find at least one card range valid");
  console.log(`✔ 5. Lab candidates also reach the goal in the raw frame (${labOk}/3 ranges valid, ${candidatesChecked} candidates verified)`);

  // 6. Helpers
  assert.equal(invertMove("R"), "R'");
  assert.equal(invertMove("R'"), "R");
  assert.equal(invertMove("U2"), "U2");
  assert.equal(htmOf(["R", "y", "U'", "x2"]), 2);
  assert.equal(coachSlotId(["R", "F"]), "RF");
  assert.equal(coachSlotId(["F", "L"]), "LF");
  console.log("✔ 6. Helper functions");

  console.log("\nAll F2L case tests passed!");
}
run().catch((e) => { console.error("Test error:", e); process.exit(1); });
