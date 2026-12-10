import assert from "node:assert/strict";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { encodeSharedSolve } from "../src/lib/shareSolve.ts";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { readSolveSource, SOLVES_STORAGE_KEY, SHARE_HASH_RE } from "../src/lib/solveSource.ts";
import type { MoveRecord } from "../src/types/solve";

const scramble = "R U R' U' F2 D L2 B";
const alg = "R U R' U' R' F R2 U' R' U' R U R' F'";
const moves: MoveRecord[] = alg.split(" ").map((move, index) => ({
  index, move, timestampMs: 200 * (index + 1), deltaMs: index === 0 ? 0 : 200, isRotation: false,
}));

const store = new Map<string, string>();
const g = globalThis as unknown as Record<string, unknown>;
g.localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
const setHash = (hash: string) => { g.window = { location: { hash } }; };

async function run() {
  const own = JSON.stringify([{ id: "mine", marker: "own" }]);
  store.set(SOLVES_STORAGE_KEY, own);
  const encoded = await encodeSharedSolve({ scramble, durationMs: 3000, penalty: "none", moves });

  setHash("");
  let src = await readSolveSource();
  assert.equal(src.shared, false);
  assert.equal(src.raw, own);
  console.log("✔ 1. Without a hash the user's records are read");

  setHash("#" + encoded);
  src = await readSolveSource();
  assert.equal(src.shared, true);
  const list = JSON.parse(src.raw!);
  assert.equal(list.length, 1);
  assert.equal(list[0].scramble, scramble);
  assert.equal(list[0].moves.length, moves.length);
  assert.equal(store.get(SOLVES_STORAGE_KEY), own);
  console.log("✔ 2. A valid share hash yields a single solve; the user's records do not change");

  setHash("#" + encoded.slice(0, encoded.length - 7) + "AAAAAAA");
  src = await readSolveSource();
  assert.equal(src.shared, false);
  assert.equal(src.raw, own);
  console.log("✔ 3. With a corrupted hash it falls back to the user's records");

  setHash("#some-other-title");
  src = await readSolveSource();
  assert.equal(src.shared, false);
  assert.ok(SHARE_HASH_RE.test("#zAbCdEfGh12") && !SHARE_HASH_RE.test("#zab") && !SHARE_HASH_RE.test("#x12345678901"));
  console.log("✔ 4. An unrelated hash is ignored");
}
run().catch((e) => { console.error(e); process.exit(1); });
