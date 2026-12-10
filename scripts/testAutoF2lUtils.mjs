import assert from "node:assert/strict";
import { stableSlotCompletions, countHtm, validSegment, percentileMedian, classifyIsolation } from "../src/lib/autoF2lUtils.ts";
const h = (slotId, values) => ({ slotId, solvedAtSteps: values });
let result = stableSlotCompletions([
  h("RB", [false,true,true,false,true,true,true]),
  h("LF", [false,false,true,true,true,true,true]),
  h("LB", [false,false,false,false,true,true,true]),
  h("FR", [false,false,false,false,false,true,true]),
], 1, 6);
assert.equal(result.find(x => x.slotId === "RB").atCross, true);
assert.equal(result.find(x => x.slotId === "RB").completionStep, 4);
assert.equal(result.find(x => x.slotId === "LF").completionStep, 2);
assert.equal(result.filter(x=>x.atCross).length, 1);
result = stableSlotCompletions([
  h("FR",[false,false,false,true,true]),
  h("BR",[false,true,true,true,true]),
], 1, 4);
assert.equal(result.find(x=>x.slotId === "BR").completionStep, 1);
assert.equal(result.find(x=>x.slotId === "BR").atCross, true);
assert.equal(countHtm([{move:"R"},{move:"y'"},{move:"U2"},{move:"x"}]), 2);
assert.equal(validSegment(5, 6, 6), true);
assert.equal(validSegment(6, 6, 6), false);
assert.equal(percentileMedian([11,7,9,13]), 10);
assert.equal(classifyIsolation([[false,false,true,true],[false,false,false,true]],0,0,2), "isolated");
assert.equal(classifyIsolation([[false,false,true,true],[false,true,false,true]],0,0,2), "interleaved");
// New optional options: temporary disturbance and the Cross-intact condition
result = stableSlotCompletions([h("FR", [false,false,true,true,false,false,true,true])], 1, 7);
assert.equal(result[0].completionStep, 6, "Without options the last uninterrupted solve is taken");
result = stableSlotCompletions([h("FR", [false,false,true,true,false,false,true,true])], 1, 7,
  { isTemporaryGap: (slotId, prevEnd, nextStart) => slotId === "FR" && prevEnd === 3 && nextStart === 6 });
assert.equal(result[0].completionStep, 2, "A temporary disturbance must keep the old placement");
result = stableSlotCompletions([h("FR", [false,false,true,true,false,false,true,true])], 1, 7,
  { isTemporaryGap: () => false });
assert.equal(result[0].completionStep, 6, "A real removal counts as a new placement");
result = stableSlotCompletions([h("FR", [false,false,true,true,true])], 1, 4,
  { crossIntactAtSteps: [true,true,false,false,true] });
assert.equal(result[0].completionStep, 4, "A moment that looks solved while Cross is broken does not count as placement");
console.log("16/16 automatic F2L helper tests passed.");
