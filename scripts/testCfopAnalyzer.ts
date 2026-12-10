import assert from "node:assert/strict";
import { Alg } from "cubing/alg";
import { cube3x3x3 } from "cubing/puzzles";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { analyzeCfopSolve } from "../src/lib/cfopAnalyzer.ts";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { getFaceConfigs, isTemporaryDisturbance } from "../src/lib/cubeSlots.ts";
import type { MoveRecord } from "../src/types/solve";

function makeMoves(algStr: string, stepMs = 100): MoveRecord[] {
  const tokens = algStr.trim().split(/\s+/).filter(Boolean);
  let t = 0;
  return tokens.map((move, index) => {
    t += stepMs;
    const base = move[0];
    const isRotation = base === "x" || base === "y" || base === "z";
    return { index, move, timestampMs: t, deltaMs: stepMs, isRotation };
  });
}

function invert(algStr: string): string {
  return Alg.fromString(algStr).invert().toString();
}

async function runTests() {
  console.log("CFOP Analyzer tests starting...\n");

  // 1. Normal Cross + 4 F2L Pair (D Cross)
  {
    const solveAlg =
      "F D R' D' " + // Cross
      "R U R' " + // P1 (FR)
      "L' U' L " + // P2 (FL)
      "R' U' R " + // P3 (BR)
      "L U L'"; // P4 (BL)
    const moves = makeMoves(solveAlg, 100);
    const res = await analyzeCfopSolve(invert(solveAlg), moves, moves.at(-1)!.timestampMs);
    assert(res, "1. The analysis result must be returned");
    assert.equal(res.crossType, "Cross");
    assert.equal(res.f2lPairs.length, 4);
    assert.equal(res.f2lTotalMs, moves.at(-1)!.timestampMs - res.cross!.endMs);
    console.log("✔ 1. Normal Cross + 4 F2L pairs passed");
  }

  // 2. X-Cross
  {
    const solveAlg = "D " + "L' U' L " + "R' U' R " + "L U L'";
    const moves = makeMoves(solveAlg, 100);
    const res = await analyzeCfopSolve(invert(solveAlg), moves, moves.at(-1)!.timestampMs);
    assert(res, "2. The analysis result must be returned");
    assert.equal(res.crossType, "X-Cross");
    assert.equal(res.xcrossSlotsCount, 1);
    assert.equal(res.f2lPairs.filter((p) => p.isXCross).length, 1);
    console.log("✔ 2. X-Cross passed");
  }

  // 3. A pair that is solved during Cross is later broken and rebuilt
  {
    const solveAlg = "D " + "R U R' U' " + "R U' R' " + "L' U' L " + "R' U' R " + "L U L'";
    const moves = makeMoves(solveAlg, 100);
    const res = await analyzeCfopSolve(invert(solveAlg), moves, moves.at(-1)!.timestampMs);
    assert(res, "3. The analysis result must be returned");
    assert.equal(res.xcrossSlotsCount, 0, "A pair that was broken and rebuilt must not count as X-Cross");
    assert.equal(res.f2lPairs.filter((p) => !p.isXCross).length, 4);
    console.log("✔ 3. Test of a pair solved in Cross and broken afterwards passed");
  }

  // 4a. Regression: three slots solved at the Cross moment remain X-Cross even if they are broken later.
  {
    const solveAlg = "D R U R' U L' U' L U' R U' R'";
    const moves = makeMoves(solveAlg, 100);
    const res = await analyzeCfopSolve(invert(solveAlg), moves, moves.at(-1)!.timestampMs);
    assert(res, "4a. The analysis result must be returned");
    assert.equal(res.crossType, "XXX-Cross");
    assert.equal(res.xcrossSlotsCount, 3);
    assert.equal(res.f2lPairs.length, 4);
    assert.deepEqual(res.f2lPairs.filter((p) => !p.isXCross).map((p) => p.slotId), ["LF"]);
    console.log("✔ 4a. The three solved slots at the Cross moment were kept");
  }

  // 4 & 5. Interleaved pairing/insertion events of two active slots.
  {
    // D Cross: LB and RB are ready; LF and FR are not solved yet.
    // LF pairing (6: corner+edge are already a joined block after L' U'), FR pairing (8), FR insertion (10), LF insertion (14).
    const solveAlg = "D R U' R' L' U' L R U R' U L' U2 L";
    const moves = makeMoves(solveAlg, 100);
    const res = await analyzeCfopSolve(invert(solveAlg), moves, moves.at(-1)!.timestampMs);
    assert(res, "4-5. The analysis result must be returned");
    assert.equal(res.cross?.endMs, 100);
    assert.equal(res.xcrossSlotsCount, 2);
    assert.equal(res.f2lPairs.length, 4);
    const activeIds = res.f2lPairs.filter((p) => !p.isXCross).map((p) => p.slotId).sort();
    assert.deepEqual(activeIds, ["FR", "LF"], "Two active slots must be detected correctly");
   assert(res.f2lTimeline, "The F2L timeline must exist");
   assert.deepEqual(res.f2lTimeline.map((e) => [e.type, e.slotId, e.metric.endMs]), [
      ["pair", "LF", 600],
      ["pair", "FR", 800],
      ["insert", "FR", 1000],
      ["insert", "LF", 1400],
    ], "Pairings and insertions must stay in chronological order without mixing up slots");
    console.log("✔ 4 & 5. Interleaved pairing/insertion events passed");
  }

  // 6. A pair being solved, broken and solved again
  {
    const solveAlg = "D " + "R U R' " + "R U' R' U2 " + "R U R'";
    const moves = makeMoves(solveAlg, 100);
    const res = await analyzeCfopSolve(invert(solveAlg), moves, moves.at(-1)!.timestampMs);
    assert(res, "6. The analysis result must be returned");
    const active = res.f2lPairs.find((p) => !p.isXCross);
    assert(active?.insertion?.endMs === moves.at(-1)!.timestampMs, "The last lasting insertion must be taken");
    console.log("✔ 6. Test of a pair solved, broken and solved again passed");
  }

  // 7. Six different Cross colors
  {
    const setups = [
      { face: "D", alg: "D R U R'" },
      { face: "U", alg: "U R' D' R" },
      { face: "F", alg: "F R B R'" },
      { face: "B", alg: "B R' F' R" },
      { face: "L", alg: "L U R U'" },
      { face: "R", alg: "R U' L' U" },
    ];
    for (const s of setups) {
      const moves = makeMoves(s.alg, 100);
      const res = await analyzeCfopSolve(invert(s.alg), moves, moves.at(-1)!.timestampMs);
      assert(res && res.cross, `7. ${s.face} Cross must be detected`);
    }
    console.log("✔ 7. Six different Cross colors passed");
  }

  // 8. x/y/z rotations not breaking the analysis
  {
    const solveAlg = "y D x' x y' R U R' z z' L' U' L";
    const moves = makeMoves(solveAlg, 100);
    const res = await analyzeCfopSolve(invert(solveAlg), moves, moves.at(-1)!.timestampMs);
    assert(res && res.cross, "8. A solve with rotations must be analyzed");
    console.log("✔ 8. x/y/z rotations test passed");
  }

  // 9. Not inventing a pairing event that cannot be detected (pairing === null)
  {
    // After Cross (F D R' D'), a pair inserted by Keyhole (D' R U' R' D) without the corner ever going to the top layer
    const solveAlg = "F D R' D' D' R U' R' D";
    const moves = makeMoves(solveAlg, 100);
    const res = await analyzeCfopSolve(invert(solveAlg), moves, moves.at(-1)!.timestampMs);
    assert(res, "9. The analysis result must be returned");
    const active = res.f2lPairs.find((p) => !p.isXCross);
    assert(active, "There must be at least one active F2L pair");
    assert.equal(active.pairing, null, "An unknown pairing must not be invented, it must be null");
    console.log("✔ 9. Undetectable pairing null test passed");
  }

  // 10. Long triggers done for another slot temporarily break a solved slot; the insertion moment must not shift.
  // LF is inserted at move 6 (700 ms); the following F' U' F and L U2 L' break and restore it (it used to give 1800 ms).
  {
    const solveAlg = "U U' F' U' F2 U F' U' F' U' F R U R' U' L U2 L' B' U2 B";
    const moves = makeMoves(solveAlg, 100);
    const res = await analyzeCfopSolve(invert(solveAlg), moves, moves.at(-1)!.timestampMs);
    assert(res?.f2lTimeline, "10. The timeline must exist");
    assert.deepEqual(res.f2lTimeline.map((e) => [e.type, e.slotId, e.metric.endMs]), [
      ["pair", "LF", 500],
      ["insert", "LF", 700],
      ["pair", "FR", 1200],
      ["insert", "FR", 1400],
      ["pair", "LB", 1600],
      ["insert", "LB", 2100],
    ], "A temporary disturbance must not shift the insertion moment");
    console.log("✔ 10. The temporary disturbance did not shift the insertion moment");
  }

  // 11. The pairing moment must not be taken from a temporarily joined look during a disturbance.
  // FR pairs at move 5 (600 ms) and is inserted at move 6; F' L F later breaks and restores it.
  {
    const solveAlg = "U R U' F U' F' R' F' L F L2 U' L B' U B U B' U' B";
    const moves = makeMoves(solveAlg, 100);
    const res = await analyzeCfopSolve(invert(solveAlg), moves, moves.at(-1)!.timestampMs);
    assert(res?.f2lTimeline, "11. The timeline must exist");
    assert.deepEqual(res.f2lTimeline.map((e) => [e.type, e.slotId, e.metric.endMs]), [
      ["pair", "FR", 600],
      ["insert", "FR", 700],
      ["pair", "LF", 1100],
      ["insert", "LF", 1300],
      ["pair", "LB", 1800],
      ["insert", "LB", 2000],
    ], "Pairing and insertion must not be taken from intermediate states during a disturbance");
    console.log("✔ 11. The fake pairing during the disturbance was not taken");
  }

  // 12. If the joined block stays intact until insertion (even if it goes down to the bottom layer), a pairing must be found.
  // RB: at move 25 (2500) corner+edge join side by side; while moving below/above the slot with B2 U B2 U
  // the block stays intact and is inserted at move 29 (2900). The old "last layer only" definition could not see this.
  {
    const solveAlg = "U F2 L2 U' L2 U F2 L2 U' F' R' U R U' F U2 L U B U' B' L' B' U2 B2 U B2 U B";
    const moves = makeMoves(solveAlg, 100);
    const res = await analyzeCfopSolve(invert(solveAlg), moves, moves.at(-1)!.timestampMs);
    assert(res, "12. The analysis result must be returned");
    const rb = res.f2lPairs.find((p) => p.slotId === "RB");
    assert(rb && !rb.isXCross, "RB must be an active slot");
    assert(rb.pairing, "A pairing must be found for an uninterrupted joined block");
    assert.equal(rb.pairing.endMs, 2500);
    assert.equal(rb.insertion?.endMs, 2900);
    console.log("✔ 12. The joined block that went to the bottom layer was found as a pairing");
  }

  // 13. Regression (false Skip): the pair joins outside the slot and outside the last layer.
  // The old rule counted all 6 RB moves as "insertion" and showed the pairing as Skip.
  {
    const scramble = "R U2' R' R' U' R U' F' U F R' U2' R U'";
    const moves = makeMoves("U U2 R2 U R' U' R2 U' F' U' F U2", 100);
    const res = await analyzeCfopSolve(scramble, moves, moves.at(-1)!.timestampMs);
    assert(res, "13. The analysis result must be returned");
    const rb = res.f2lPairs.find((p) => p.slotId === "RB");
    assert(rb && !rb.isXCross, "RB must be an active slot");
    assert(rb.pairing && rb.pairing.htmCount > 0, "The user's own pairing must not be Skip");
    assert.equal(rb.pairing.endMs, 600);
    assert.equal(rb.insertion?.endMs, 700);
    assert.equal(rb.insertion?.htmCount, 1);
    console.log("✔ 13. A pair joined outside the slot was not counted as Skip");
  }

  // 14. Regression: LF is inserted with the L move (700); the following F' ... F2 ... F' window (3 touches, the pair
  // only rotates in the F layer) must not count as a real re-insertion. It used to shift the LF insertion to 1300
  // and another pair finishing on the same move left the insertion at 0 HTM.
  {
    const scramble = "L' U L U2' R' U R F U F' F' U' F U'";
    const moves = makeMoves("U U L' F' U' F L F' U F2 R' F' R U2 R' U' R", 100);
    const res = await analyzeCfopSolve(scramble, moves, moves.at(-1)!.timestampMs);
    assert(res, "14. The analysis result must be returned");
    const insertions = Object.fromEntries(
      res.f2lPairs.filter((p) => !p.isXCross).map((p) => [p.slotId, p.insertion])
    );
    assert.equal(insertions.FR?.endMs, 1300);
    assert.equal(insertions.RB?.endMs, 1700);
    for (const [id, ins] of Object.entries(insertions)) {
      assert(ins && ins.htmCount > 0, `${id} insertion must not be left at 0 HTM`);
    }
    console.log("✔ 14. A pair that rotates on the same face and returns did not shift the insertion");
  }

  // 15. isTemporaryDisturbance: only a pair staying in the same face's layer is temporarily disturbed.
  {
    const kp = await cube3x3x3.kpuzzle();
    const cfg = getFaceConfigs(kp)["D"];
    const statesFor = (alg: string) => {
      let st = kp.defaultPattern();
      const out = [st];
      for (const m of alg.split(" ")) out.push((st = st.applyMove(m)));
      return out;
    };
    const lf = cfg.slots.find((sl: { slotId: string }) => sl.slotId === "LF")!;
    const fr = cfg.slots.find((sl: { slotId: string }) => sl.slotId === "FR")!;
    // 3-touch F' ... F2 ... F': LF only rotates in the F layer and returns to where it started.
    const a = "F' U' F2 R' F'";
    assert(isTemporaryDisturbance(statesFor(a), lf, 0, 5), "F' U' F2 R' F' must be a temporary disturbance");
    // 2-touch R ... R': FR only rotates in the R layer (L does not touch the pair).
    assert(isTemporaryDisturbance(statesFor("R L R'"), fr, 0, 3), "R L R' must be a temporary disturbance");
    // If the pair is lifted to the top layer with R U R' and put back with R U' R' (U touches the pair) it is a real removal.
    assert.equal(isTemporaryDisturbance(statesFor("R U R' R U' R'"), fr, 0, 6), false);
    console.log("✔ 15. The temporary disturbance definition works per face layer");
  }

  // 16. Every slot has a single pair number: the Pair and Insert cards carry the same number
  // and the number matches the f2lPairs order (X-Cross slots first), even if LF pairs first and FR is inserted first.
  {
    const solveAlg = "D R U' R' L' U' L R U R' U L' U2 L";
    const moves = makeMoves(solveAlg, 100);
    const res = await analyzeCfopSolve(invert(solveAlg), moves, moves.at(-1)!.timestampMs);
    assert(res?.f2lTimeline, "16. The timeline must exist");
    const numberOf = (type: string, slotId: string) => {
      const ev = res.f2lTimeline!.find((e) => e.type === type && e.slotId === slotId);
      return ev?.label.match(/#(\d+)/)?.[1];
    };
    for (const id of ["FR", "LF"]) {
      assert(numberOf("pair", id), `There must be a Pair event for ${id}`);
      assert.equal(numberOf("pair", id), numberOf("insert", id), `${id}: Pair and Insert must carry the same number`);
    }
    res.f2lPairs.forEach((p, i) => {
      if (!p.isXCross) assert.equal(numberOf("insert", p.slotId), String(i + 1), `${p.slotId}: the number must match the f2lPairs order`);
    });
    console.log("✔ 16. Pair/Insert numbers are fixed per slot");
  }

  // 17. A real user solve (first 71 moves): the cube starts with the inspection rotations at the end of the scramble,
  // and the solve has y/z rotations and a wide move (r'). At move 25 (5000 ms) a GREEN cross
  // forms by chance and is broken immediately. The analyzer used to count green as Cross and pile all later F2L
  // events at the end of the solve. The real cross: White X-Cross.
  {
    const scramble =
      "R' L' B2 F D F U2 D2 R D2 F2 U' F' U' B2 F' R2 F U2 D' y' z z y y y' y' y y' x y' z y y y y' y y'";
    const solveAlg = [
      "U' B' B' U U L L R U F F",
      "y y' y' y' U U y' U y L'",
      "U' L y' U' U' R' F R U y'",
      "U y' y' R U U' U' R' U U",
      "R U' R' y U' U' R U' R' U",
      "y L' U' L U' U' U' R' F R",
      "F' R U' R' U' U' r' U' R U'",
    ].join(" ");
    const moves = makeMoves(solveAlg, 200);
    const res = await analyzeCfopSolve(scramble, moves, moves.at(-1)!.timestampMs);
    assert(res, "17. The analysis result must be returned");
    assert.equal(res.crossColor, "White", "A chance green cross must not count as Cross");
    assert.equal(res.crossType, "X-Cross");
    assert.deepEqual(
      res.f2lTimeline?.filter((e) => e.type === "insert").map((e) => e.slotId),
      ["LF", "LB", "RB"],
      "Slots must be inserted one by one, at different moments"
    );
    const endTimes = res.f2lTimeline!.filter((e) => e.type === "insert").map((e) => e.metric.endMs);
    assert(new Set(endTimes).size === endTimes.length, "Insertions must happen at different moments");
    console.log("✔ 17. The real Cross face was chosen instead of the chance cross");
  }

  // 18. The WHOLE of the same real solve (96 moves, including OLL/PLL). Since the cube is fully solved at the end, every face's
  // "cross + 4 slots" completes on the last move; the chance green cross (move 24) and the real white cross
  // tied 4-4 on the progress score and the "first cross" rule picked green.
  {
    const scramble =
      "R' L' B2 F D F U2 D2 R D2 F2 U' F' U' B2 F' R2 F U2 D' y' z z y y y' y' y y' x y' z y y y y' y y'";
    const solveAlg =
      "U' B' B' U U L L R U F F y y' y' y' U U y' U y L' U' L y' U' U' R' F R U y' U y' y' R U U' U' R' U U R U' R' y U' U' R U' R' U y L' U' L U' U' U' R' F R F' R U' R' U' U' r' U' R U' R' U U r U y' y' R U R' D U' R R U' R U' R' U R' U R' R' U' D'";
    const moves = makeMoves(solveAlg, 200);
    assert.equal(moves.length, 96);
    const res = await analyzeCfopSolve(scramble, moves, moves.at(-1)!.timestampMs);
    assert(res, "18. The analysis result must be returned");
    assert.equal(res.crossColor, "White", "A chance green cross must not count as Cross");
    assert.equal(res.crossType, "X-Cross");
    assert.equal(res.cross!.htmCount, 22);
    const ins = res.f2lTimeline!.filter((e) => e.type === "insert");
    assert.deepEqual(ins.map((e) => e.slotId), ["LF", "LB", "RB"]);
    assert.deepEqual(ins.map((e) => e.metric.endMs), [8800, 11000, 13000]);
    assert(ins.every((e) => e.metric.htmCount > 0), "No insertion must be 0 moves");
    const pairs = res.f2lTimeline!.filter((e) => e.type === "pair");
    assert.equal(pairs.length, 3, "All three pairs must be visible, none Skip");
    assert(pairs.every((e) => e.metric.htmCount > 0));
    assert.equal(res.f2lTotalMs, 13000 - res.cross!.endMs);
    assert.equal(res.oll?.htmCount, 10);
    assert.equal(res.oll?.endMs, 15000);
    assert.equal(res.pll?.endMs, 19200);
    console.log("✔ 18. The whole real solve (including OLL/PLL) was analyzed correctly");
  }

  // 19. A real solve shared by the user: two cube layers (U corners + middle edges) and 2 Cross edges
  // ready at move 54, the remaining two Cross edges are added with "L R' F2 L' R"; white Cross + 4 slots complete only at move 76
  // (13.04 s) together, followed by OLL (11), Y-perm (17) and AUF (U2). The green face's cross
  // formed briefly at move 54, so the old analyzer picked green and piled OLL/PLL/AUF at the end (0 moves).
  {
    const scramble =
      "B' R B' U' F2 D F D L' D R D B' F' R F2 R D2 R' U' y' y' y' y' z z y' y y' y' y y' y' y y y' y y' y' y x y' z y";
    const solveAlg = [
      "F L F y y y' y U' R' F R y' y' y' y R U R' U y' R U'",
      "R' U y' R U R' U y' y' y y y' U y' R U R' U U R U' R'",
      "y U y' R' U' U' R U R' U' R L R' F F L' R U' y L R' F",
      "F L' R y' U L R' F F L' R U' r U R' U' r' R U R U' R'",
      "y' y' y' F R U' R' U' R U R' F' R U R' U' R' F R F' U U",
    ].join(" ");
    const times = [
      0, 62, 156, 383, 907, 1125, 1788, 1971, 2075, 2144, 2263, 2406, 2663, 3207, 3443, 3705, 3772, 3933, 3991, 4142, 4295, 4411,
      4478, 4692, 4723, 4884, 4964, 5092, 5196, 5304, 5727, 6563, 6838, 7032, 7489, 7507, 7776, 7860, 8006, 8093, 8229, 8295, 8423, 8471,
      8549, 9141, 9458, 9578, 9691, 9843, 9899, 9975, 10122, 10188, 10279, 10581, 10612, 10722, 10893, 10930, 11028, 11141, 11321, 11398, 11571, 11666,
      11858, 11879, 11996, 12321, 12377, 12595, 12621, 12713, 12891, 12991, 13039, 13580, 13723, 13875, 13940, 14078, 14172, 14294, 14395, 14508, 14593, 14690,
      15006, 15283, 15827, 15989, 16084, 16189, 16258, 16341, 16408, 16474, 16610, 16691, 16762, 16825, 16964, 16989, 17094, 17130, 17255, 17282, 17390, 17525,
    ];
    const tokens = solveAlg.split(" ");
    assert.equal(tokens.length, 110);
    const moves: MoveRecord[] = tokens.map((move, index) => ({
      index,
      move,
      timestampMs: times[index],
      deltaMs: index === 0 ? 0 : times[index] - times[index - 1],
      isRotation: /^[xyz]/.test(move),
    }));
    const res = await analyzeCfopSolve(scramble, moves, moves.at(-1)!.timestampMs);
    assert(res, "19. The analysis result must be returned");
    assert.equal(res.crossColor, "White", "White Cross, not green");
    assert.equal(res.crossType, "XXXX-Cross", "The cross and 4 slots finished at the same time");
    assert.equal(res.cross!.endMs, 13039);
    assert.equal(res.cross!.htmCount, 57);
    assert.equal(res.f2lTotalMs, 0, "No F2L work was left after the cross");
    assert.equal(res.oll!.htmCount, 11);
    assert.equal(res.oll!.endMs, 14690);
    assert.equal(res.pll!.htmCount, 17);
    assert.equal(res.pll!.endMs, 17282);
    assert.equal(res.auf!.htmCount, 2);
    assert.equal(res.auf!.endMs, 17525);
    console.log("✔ 19. Shared real solve: White Cross, OLL/PLL/AUF correct");
  }

  console.log("\nAll CFOP Analyzer tests passed successfully!");
}

runTests().catch((err) => {
  console.error("Test error:", err);
  process.exit(1);
});
