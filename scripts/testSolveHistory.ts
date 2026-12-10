import assert from "node:assert/strict";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { selectRecentAnalyzedSolves } from "../src/lib/solveHistory.ts";

const mk = (n: number, extra: Record<string, unknown> = {}) => ({ id: `s${n}`, createdAt: n, moves: [{}], cfop: {}, ...extra });

// Like the Timer page: newest first, 150 solves
const newestFirst = Array.from({ length: 150 }, (_, i) => mk(150 - i));
let picked = selectRecentAnalyzedSolves(newestFirst, 100);
assert.equal(picked.length, 100);
assert.equal(picked[0].id, "s150", "the newest solve must come first");
assert.equal(picked.at(-1)!.id, "s51", "the oldest selected must be s51 (s1..s50 are left out)");
assert(picked.every((s: { createdAt: number }) => s.createdAt > 50));
console.log("✔ 1. The newest 100 of 150 solves are selected (the old .slice(-100) took the oldest 100)");

// By createdAt even if the order is broken/shuffled
const shuffled = [...newestFirst].sort((a, b) => ((a.id.length * 7 + a.createdAt * 31) % 13) - ((b.id.length * 7 + b.createdAt * 31) % 13));
picked = selectRecentAnalyzedSolves(shuffled, 100);
assert.deepEqual(picked.map((s: { id: string }) => s.id), newestFirst.slice(0, 100).map((s) => s.id));
console.log("✔ 2. Independent of array order, by createdAt");

// Records missing analysis/moves and corrupted records are dropped; with fewer records than the limit all are returned
const messy = [mk(3), { id: "x", createdAt: 9, moves: [{}] }, null, "x", mk(2, { moves: "none" }), mk(1)];
picked = selectRecentAnalyzedSolves(messy, 100);
assert.deepEqual(picked.map((s: { id: string }) => s.id), ["s3", "s1"]);
assert.deepEqual(selectRecentAnalyzedSolves({ not: "array" }, 100), []);
assert.deepEqual(selectRecentAnalyzedSolves(newestFirst, 0), []);
console.log("✔ 3. Corrupted records are dropped, non-array data is safe");

// Without createdAt the record order (newest first) is kept
const noTime = [mk(0, { id: "a", createdAt: undefined }), mk(0, { id: "b", createdAt: undefined })];
assert.deepEqual(selectRecentAnalyzedSolves(noTime, 1).map((s: { id: string }) => s.id), ["a"]);
console.log("✔ 4. Without createdAt the record order is kept");
