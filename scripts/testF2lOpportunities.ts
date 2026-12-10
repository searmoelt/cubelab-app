import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { analyzeCfopSolve } from "../src/lib/cfopAnalyzer.ts";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { findF2lOpportunities, groupTopOpportunities, opportunityScore, rankOpportunities, MIN_PAIR_HTM } from "../src/lib/f2lOpportunities.ts";
import type { MoveRecord, SolveRecord } from "../src/types/solve";

const src = readFileSync(new URL("./testF2lCase.ts", import.meta.url), "utf8");
const scramble = /const scramble = "([^"]+)"/.exec(src)![1];
const solveAlg = /const solveAlg =\s*\n?\s*"([^"]+)"/.exec(src)![1];
const moves: MoveRecord[] = solveAlg.split(" ").map((move, index) => ({
  index, move, timestampMs: (index + 1) * 200, deltaMs: 200, isRotation: /^[xyz]/.test(move),
}));

async function run() {
  // 1. Score formula
  assert.equal(opportunityScore(4, 1, false, 0), 4);
  assert.equal(opportunityScore(4, 3, false, 0), 6);             // 4 x (1 + 0.25 x 2)
  assert.equal(opportunityScore(4, 1, true, 0), 5);              // rotation +1
  assert.equal(opportunityScore(4, 1, false, 5000), 5);          // 5 sn x 0.2
  console.log("✔ 1. Score formula: repeats, rotations, time");

  // 2. Ranking: a repeated case moves ahead (3 x 1.5 = 4.5 > 4), highest score first
  const mk = (key: string, saved: number, caseName: string | null, createdAt = 1) => ({
    key, solve: { createdAt } as unknown as SolveRecord,
    card: { hasRotation: false, elapsedMs: 0 } as never, result: {} as never,
    currentHtm: 12, bestHtm: 12 - saved, savedMoves: saved, caseName,
  });
  const ranked = rankOpportunities([mk("a", 4, null), mk("b", 3, "F2L 9"), mk("c", 3, "F2L 9"), mk("d", 3, "F2L 9"), mk("e", 5, null)]);
  assert.deepEqual(ranked.map((r: { key: string }) => r.key), ["e", "b", "c", "d", "a"]);
  assert.equal(ranked[1].frequency, 3);
  assert.equal(ranked[1].score, 4.5);
  assert.equal(ranked[0].frequency, 1);
  console.log("✔ 2. Ranking: score, repeat multiplier, stable order on ties");

  // 3. On a real solve: verified opportunities appear even with a single solve
  const cfop = await analyzeCfopSolve(scramble, moves, moves.at(-1)!.timestampMs);
  assert(cfop);
  const record = { id: "t", createdAt: 5, scramble, durationMs: 19200, moves, htmCount: 82, tps: 4, maxPauseMs: 0, pauseCount: 0, cfop } as unknown as SolveRecord;
  const progress: number[] = [];
  const found = await findF2lOpportunities([record], { limit: 30, onProgress: (done: number) => progress.push(done) });
  assert(found.length >= 1, "at least one opportunity must be found with a single solve");
  assert(found.every((f: { savedMoves: number; bestHtm: number; currentHtm: number; card: { htm: number } }) => f.savedMoves > 0 && f.bestHtm < f.currentHtm && f.currentHtm >= MIN_PAIR_HTM));
  assert(found.every((f: { result: { ok: boolean; candidates: unknown[] } }) => f.result.ok && f.result.candidates.length > 0));
  for (let i = 1; i < found.length; i++) assert(found[i - 1].score >= found[i].score, "descending order by score");
  assert(progress.length >= found.length && progress.at(-1) === progress.length, "progress must be reported for every pair");
  console.log(`✔ 3. ${found.length} verified opportunities from a single solve; best is ${found[0].card.slotId} −${found[0].savedMoves} HTM (${found[0].caseName ?? "generated candidate"})`);

  // 4. Edge cases: cancel, limit 0, DNF and records without analysis
  assert.deepEqual(await findF2lOpportunities([record], { limit: 30, isCancelled: () => true }), []);
  assert.deepEqual(await findF2lOpportunities([record], { limit: 0 }), []);
  assert.deepEqual(await findF2lOpportunities([{ ...record, penalty: "DNF" }], { limit: 30 }), []);
  assert.deepEqual(await findF2lOpportunities([{ ...record, cfop: undefined }], { limit: 30 }), []);
  console.log("✔ 4. Cancel, limit 0, DNF and a record without analysis are safe");

  // 5. Grouping by case: the same case in one card, other sightings in `similar`; the "+ setup" suffix counts as the same case
  const rankedMixed = rankOpportunities([mk("a", 4, null), mk("b", 3, "F2L 9"), mk("c", 3, "F2L 9 + setup"), mk("d", 3, "F2L 9"), mk("e", 5, null), mk("f", 2, "F2L 7")]);
  const groups = groupTopOpportunities(rankedMixed, 5);
  assert.deepEqual(groups.map((g: { key: string }) => g.key), ["e", "b", "a", "f"], "5 opportunities collapse into 4 cases, order is kept");
  assert.deepEqual(groups[1].similar.map((o: { key: string }) => o.key).sort(), ["c", "d"]);
  assert.equal(groups[1].frequency, 3);
  assert.equal(groupTopOpportunities(rankedMixed, 2).length, 2, "count limit");
  console.log("✔ 5. The same case is grouped into one card; the top 5 do not consist of the same case");

  // 6. Cache: on the second scan the solve is not re-analyzed and the result is the same; a changed solve is invalidated
  const store = new Map<string, string>();
  const storage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
  const first: number[] = [], second: number[] = [];
  const a = await findF2lOpportunities([record], { limit: 30, storage, onProgress: (_d: number, t: number) => first.push(t) });
  assert(first.length > 0 && store.size === 1, "the first scan runs and writes");
  const b = await findF2lOpportunities([record], { limit: 30, storage, onProgress: (_d: number, t: number) => second.push(t) });
  assert.equal(second.length, 0, "no analysis runs for a solve coming from the cache");
  assert.deepEqual(b.map((x: { key: string; score: number; savedMoves: number }) => [x.key, x.score, x.savedMoves]), a.map((x: { key: string; score: number; savedMoves: number }) => [x.key, x.score, x.savedMoves]));
  assert.equal(b[0].solve, record, "the solve object comes from the current record");
  const changed = { ...record, moves: record.moves.slice(0, -1) };
  const third: number[] = [];
  await findF2lOpportunities([changed], { limit: 30, storage, onProgress: (_d: number, t: number) => third.push(t) });
  assert(third.length > 0, "a solve whose moves changed is rescanned");
  const broken = { getItem: () => "{broken json", setItem: () => { throw new Error("quota"); } };
  assert((await findF2lOpportunities([record], { limit: 30, storage: broken })).length >= 1, "corrupted/full storage does not block the scan");
  console.log("✔ 6. Cache: hit, invalidation and corrupted storage");

  console.log("\nAll F2L opportunity tests passed!");
}
run().catch((e) => { console.error("Test error:", e); process.exit(1); });
