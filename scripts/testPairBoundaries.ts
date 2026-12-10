import assert from "node:assert/strict";
import { cube3x3x3 } from "cubing/puzzles";
import { Alg } from "cubing/alg";
import { decodeSharedSolve } from "@/lib/shareSolve";
import { analyzeCfopSolve } from "@/lib/cfopAnalyzer";
import { buildPairCards } from "@/lib/f2lCase";
import { inspectF2lSegment } from "@/lib/f2lEfficiency";
import { getFaceConfigs, isCrossSolved, isSlotSolved, normalizeOrientation } from "@/lib/cubeSlots";

// A real share link: the RB pair is solved at step 38, then F U R U' R' F' temporarily breaks RB and restores it.
const HASH = "zbVA9jx0hDPwriIZmCsaYry2fIqqtVtrqlC4pc4mU6KS9KP89Mty7e8UJZOxhPB7461_8RvjffvNHcF_cLm64I7g9uJvMxIBdrBridoNOdwvuEOOc4l7dq7uCu9YK971OD__Nb9RcI_wvv_nnn8_fPfyPNe8M7jCxm4kONxZwrO7Dne7OsTDTfUUL13s438nXB9OQK6ww7PbtasxoiTtm8abwIXI-sM-5xoOZET4DzmVmdjz4GOs9d637VA__x29PEZSIohAmUCpShaihCsYKxg6SYEuQmNFrRG2gNGRjJJARWUDmRRRFLxMtJYIVLAqNSD2BLaN1UK1Vrc0oGtErGifWM4QNqSmYCO1oAkpGIpgJpgi1o6AISkYuBUIFqwlkg6gNJYE6n0M2E9emSNN6AXtCKehW0V5P7cgNnHaILmBKqAVMArW_yESyuR0qFdV-pZt6WY2xm3Nz1St6R07TflUbovXrv_8";

async function run() {
  const rec = await decodeSharedSolve(HASH);
  assert(rec, "the link must decode");
  const cfop = await analyzeCfopSolve(rec.scramble, rec.moves, rec.durationMs);
  assert(cfop);
  const record = { ...rec, cfop };

  // 1. Every card really ends at the first lasting solve of its own slot; cards are consecutive and do not overlap.
  const cards = await buildPairCards(record);
  assert.deepEqual(cards.map((c) => c.slotId), ["LB", "RB", "LF", "FR"]);
  const rb = cards.find((c) => c.slotId === "RB")!;
  assert.equal(rb.endStep, 38, "RB ends at step 38 (not the analyzer's 48)");
  assert.equal(rb.htm, 11, "the RB pair is 11 moves (excluding rotations)");
  for (let i = 1; i < cards.length; i++) assert.equal(cards[i].startStep, cards[i - 1].endStep, "cards are consecutive");
  assert.equal(cards.find((c) => c.slotId === "LF")!.startStep, 38, "LF starts where RB ends");
  console.log("✔ 1. Card boundaries are verified from the cube state (RB: 24→38)");

  // 2. At the end of every card the target slot, Cross and previous slots are solved.
  const kp = await cube3x3x3.kpuzzle();
  const cfg = getFaceConfigs(kp)["U"];
  const stateAt = (n: number) => {
    let p = kp.defaultPattern().applyAlg(Alg.fromString(rec.scramble));
    for (let i = 0; i < n; i++) p = p.applyMove(rec.moves[i].move);
    return normalizeOrientation(p);
  };
  const done: string[] = [];
  for (const c of cards) {
    const st = stateAt(c.endStep);
    assert(isCrossSolved(st, cfg));
    for (const id of [...done, c.slotId]) assert(isSlotSolved(st, cfg.slots.find((s) => s.slotId === id)!), `${id} must be solved`);
    done.push(c.slotId);
  }
  console.log("✔ 2. At the end of every card Cross + target + previous slots are solved");

  // 3. In the corrected RB range a real alternative is now searched for and found (previously 0 candidates at 19 HTM).
  const res = await inspectF2lSegment(record as never, rb.startStep, rb.endStep, rb.slotId);
  assert(res.ok);
  assert(res.candidates.length > 0 && res.candidates[0].htm < rb.htm, "a shorter verified alternative must be found for RB");
  console.log(`✔ 3. RB: ${rb.htm} → ${res.candidates[0].htm} HTM (${res.candidates[0].caseName ?? "generated candidate"})`);

  // 4. For undisturbed solves (end = first solved) the analyzer boundaries are kept as they are.
  const lb = cards.find((c) => c.slotId === "LB")!, fr = cards.find((c) => c.slotId === "FR")!;
  assert.equal(lb.endStep, 24); assert.equal(fr.endStep, 65);
  console.log("✔ 4. The correct boundaries (LB 24, FR 65) are unchanged");
  console.log("\nAll pair boundary tests passed!");
}
run().catch((e) => { console.error("Test error:", e); process.exit(1); });
