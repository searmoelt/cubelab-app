import assert from "node:assert/strict";
import { loadDemoSolve } from "@/lib/demoSolve";
import { buildTimelineMarkers, findSkippedPairings, getActiveStageLabel, stepAtTime } from "@/components/replay/timelineMarkers";

async function run() {
  const solve = await loadDemoSolve();
  const cfop = solve.cfop!;
  const total = Math.max(solve.durationMs, 1);

  // 1. Markers: sorted by time, all inside the solve, unique ids, Pair/Insert labels
  const markers = buildTimelineMarkers(cfop, total);
  assert(markers.length >= 6, "a full CFOP solve must produce several markers");
  for (let i = 1; i < markers.length; i++) assert(markers[i - 1].timeMs <= markers[i].timeMs, "markers must be sorted");
  assert(markers.every((m) => m.timeMs > 0 && m.timeMs < total), "markers must lie inside the solve");
  assert.equal(new Set(markers.map((m) => m.id)).size, markers.length, "marker ids must be unique");
  assert(markers.some((m) => /^Pa\d+$/.test(m.label)) && markers.some((m) => /^In\d+$/.test(m.label)), "Pair and Insert markers expected");
  assert.deepEqual(buildTimelineMarkers(undefined, total), [], "no analysis → no markers");
  console.log(`✔ 1. ${markers.length} timeline markers: sorted, unique, inside the solve`);

  // 2. stepAtTime: monotonic and bounded
  assert.equal(stepAtTime(solve.moves, -10), 0, "no move before the first timestamp");
  assert.equal(stepAtTime(solve.moves, total + 1000), solve.moves.length, "all moves at the end");
  const mid = solve.moves[10].timestampMs;
  assert(stepAtTime(solve.moves, mid) >= 11, "the move at `mid` is included");
  let prev = 0;
  for (let t = 0; t <= total; t += 250) { const s = stepAtTime(solve.moves, t); assert(s >= prev, "monotonic"); prev = s; }
  console.log("✔ 2. stepAtTime is bounded and monotonic");

  // 3. Active stage label follows the phases
  assert.equal(getActiveStageLabel(undefined, 100), null, "no analysis → no label");
  assert.equal(getActiveStageLabel(cfop, 1), cfop.crossType || "Cross", "start of the solve is Cross");
  assert.equal(getActiveStageLabel(cfop, (cfop.oll!.startMs + cfop.oll!.endMs) / 2), "OLL", "inside OLL");
  assert.equal(getActiveStageLabel(cfop, (cfop.pll!.startMs + cfop.pll!.endMs) / 2), "PLL", "inside PLL");
  assert(String(getActiveStageLabel(cfop, cfop.cross!.endMs + 50)).startsWith("F2L"), "after Cross comes F2L");
  console.log("✔ 3. Active stage label follows Cross → F2L → OLL → PLL");

  // 4. Skipped pairings never include X-Cross slots and need an insertion
  const skipped = findSkippedPairings(cfop);
  assert(skipped.every(({ pair }) => !pair.isXCross && Boolean(pair.insertion)), "skip rules");
  assert.deepEqual(findSkippedPairings(undefined), []);
  console.log(`✔ 4. Skipped pairings: ${skipped.length}`);

  console.log("\nAll replay timeline tests passed!");
}
run().catch((e) => { console.error("Test error:", e); process.exit(1); });
