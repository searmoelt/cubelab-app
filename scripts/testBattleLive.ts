import assert from "node:assert/strict";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { reconcileLive, stepAtTime, validReplayTimeline } from "../src/lib/battleLive.ts";

// reconcileLive
assert.deepEqual(reconcileLive([], 0, ["R", "U"]), { kind: "append", next: ["R", "U"], fresh: ["R", "U"] });
assert.deepEqual(reconcileLive(["R", "U"], 2, ["F"]), { kind: "append", next: ["R", "U", "F"], fresh: ["F"] });
assert.deepEqual(reconcileLive(["R", "U"], 3, ["F"]), { kind: "gap" }, "missing moves: request the full list");
assert.deepEqual(reconcileLive(["R", "U"], 0, ["R", "U"]), { kind: "none" }, "same chunk repeated");
assert.deepEqual(reconcileLive(["R", "U"], 0, ["R", "U", "F", "D"]), { kind: "append", next: ["R", "U", "F", "D"], fresh: ["F", "D"] }, "full list: the overlapping part is skipped");
assert.deepEqual(reconcileLive(["R", "U"], 1, ["U", "F"]), { kind: "append", next: ["R", "U", "F"], fresh: ["F"] }, "partial overlap");
assert.deepEqual(reconcileLive(["R", "U", "F"], 0, ["L"]), { kind: "reset", next: ["L"] }, "contradicting full list: replace");
assert.deepEqual(reconcileLive(["R", "U", "F"], 1, ["B"]), { kind: "gap" }, "contradiction in the middle: request the full list");
assert.deepEqual(reconcileLive(["R"], -1, ["F"]), { kind: "none" });
assert.deepEqual(reconcileLive(["R"], 1, []), { kind: "none" });
const have = ["R"]; reconcileLive(have, 1, ["U"]); assert.deepEqual(have, ["R"], "input is not mutated");
console.log("✔ reconcileLive");

// stepAtTime
const times = [100, 200, 200, 350, 900];
assert.equal(stepAtTime(times, -1), 0);
assert.equal(stepAtTime(times, 99), 0);
assert.equal(stepAtTime(times, 100), 1);
assert.equal(stepAtTime(times, 200), 3, "two moves at the same time");
assert.equal(stepAtTime(times, 899), 4);
assert.equal(stepAtTime(times, 900), 5);
assert.equal(stepAtTime(times, 1e9), 5);
assert.equal(stepAtTime([], 5), 0);
console.log("✔ stepAtTime");

// validReplayTimeline
const ok = validReplayTimeline({ moves: ["R", "y", "U", "x'"], timestampsMs: [10, 20, 20, 40] });
assert(ok);
assert.deepEqual(ok.htmAt, [0, 1, 1, 2, 2], "rotations are not counted in HTM");
assert.equal(validReplayTimeline(null), null);
assert.equal(validReplayTimeline({ moves: [], timestampsMs: [] }), null);
assert.equal(validReplayTimeline({ moves: ["R"], timestampsMs: null }), null, "no timestamp");
assert.equal(validReplayTimeline({ moves: ["R", "U"], timestampsMs: [5] }), null, "length mismatch");
assert.equal(validReplayTimeline({ moves: ["R", "U"], timestampsMs: [9, 5] }), null, "decreasing time");
assert.equal(validReplayTimeline({ moves: ["R", "U"], timestampsMs: [-1, 5] }), null, "negative time");
assert.equal(validReplayTimeline({ moves: ["R", "U"], timestampsMs: [1, NaN] }), null);
console.log("✔ validReplayTimeline");
console.log("\nAll battle helper tests passed!");
