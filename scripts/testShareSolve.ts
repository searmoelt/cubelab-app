import assert from "node:assert/strict";
// @ts-expect-error -- Direct .ts import for the Node test runner; no emitted JS.
import { encodeSharedSolve, decodeSharedSolve } from "../src/lib/shareSolve.ts";
import type { MoveRecord } from "../src/types/solve";

const scramble =
  "R' L' B2 F D F U2 D2 R D2 F2 U' F' U' B2 F' R2 F U2 D' y' z z y y y' y' y y' x y' z y y y y' y y'";
const solveAlg =
  "U' B' B' U U L L R U F F y y' y' y' U U y' U y L' U' L y' U' U' R' F R U y' U y' y' R U U' U' R' U U R U' R' y U' U' R U' R' U y L' U' L U' U' U' R' F R F' R U' R' U' U' r' U' R U' R' U U r U y' y' R U R' D U' R R U' R U' R' U R' U R' R' U' D'";

function makeMoves(): MoveRecord[] {
  let t = 1234;
  return solveAlg.split(" ").map((move, index) => {
    const delta = index === 0 ? 0 : 90 + ((index * 37) % 260);
    t += delta;
    return { index, move, timestampMs: t, deltaMs: delta, isRotation: /^[xyz]/.test(move) };
  });
}

function b64url(text: string): string {
  return Buffer.from(text).toString("base64url");
}

async function run() {
  const moves = makeMoves();
  const input = { scramble, durationMs: 19876, penalty: "+2" as const, moves };

  // 1. Round trip: moves, times and derived fields come back exactly
  const encoded: string = await encodeSharedSolve(input);
  assert.match(encoded, /^[zr][A-Za-z0-9_-]+$/, "must only contain URL-safe characters");
  assert(encoded.length < 1500, `The link must stay short (${encoded.length})`);
  const back = await decodeSharedSolve(encoded);
  assert(back, "1. Must decode back");
  assert.equal(back.scramble, scramble);
  assert.equal(back.durationMs, 19876);
  assert.equal(back.penalty, "+2");
  assert.deepEqual(
    back.moves.map((m: MoveRecord) => [m.move, m.timestampMs, m.isRotation]),
    moves.map((m) => [m.move, m.timestampMs, m.isRotation])
  );
  assert.equal(back.htmCount, moves.filter((m) => !m.isRotation).length);
  assert.equal(back.moves[0].deltaMs, 0);
  assert.equal(back.moves[5].deltaMs, moves[5].timestampMs - moves[4].timestampMs);
  const withHash = await decodeSharedSolve("#" + encoded);
  assert(withHash, "a leading # is accepted");
  assert.deepEqual(withHash.moves, back.moves);
  console.log(`✔ 1. Round trip is correct (link ${encoded.length} characters)`);

  // 2. Corrupted / truncated / foreign data returns null and does not throw
  for (const bad of ["", "z", "x123", "z!!!", encoded.slice(0, 40), "r" + b64url("not json"), "z" + b64url("abc")]) {
    assert.equal(await decodeSharedSolve(bad), null, `Must be rejected: ${bad.slice(0, 20)}`);
  }
  console.log("✔ 2. Corrupted data was rejected");

  // 3. Validation: invalid move, length mismatch, negative/huge time, invalid penalty
  const raw = (o: Record<string, unknown>) =>
    "r" + b64url(JSON.stringify({ v: 1, s: "R U", d: 1000, p: "none", m: "R U", t: [100, 100], ...o }));
  assert(await decodeSharedSolve(raw({})), "valid base");
  assert.equal(await decodeSharedSolve(raw({ m: "R <script>" , t: [1, 1] })), null);
  assert.equal(await decodeSharedSolve(raw({ m: "R Q", t: [1, 1] })), null);
  assert.equal(await decodeSharedSolve(raw({ t: [100] })), null);
  assert.equal(await decodeSharedSolve(raw({ t: [100, -5] })), null);
  assert.equal(await decodeSharedSolve(raw({ t: [100, 1.5] })), null);
  assert.equal(await decodeSharedSolve(raw({ t: [100, 99999999] })), null);
  assert.equal(await decodeSharedSolve(raw({ d: -1 })), null);
  assert.equal(await decodeSharedSolve(raw({ p: "hack" })), null);
  assert.equal(await decodeSharedSolve(raw({ s: "R U <img>" })), null);
  assert.equal(await decodeSharedSolve(raw({ v: 2 })), null);
  assert.equal(await decodeSharedSolve(raw({ m: "", t: [] })), null);
  console.log("✔ 3. Invalid fields were rejected");

  // 4. Compression bomb: small link, huge expansion → rejected
  const bomb = "z" + Buffer.from(await (async () => {
    const stream = new Blob([Buffer.alloc(5_000_000, 65)]).stream().pipeThrough(new CompressionStream("deflate-raw"));
    return new Uint8Array(await new Response(stream).arrayBuffer());
  })()).toString("base64url");
  assert(bomb.length < 60_000);
  assert.equal(await decodeSharedSolve(bomb), null);
  console.log("✔ 4. Compression bomb was rejected");

  // 5. The raw (uncompressed) format works too
  const rawLink = "r" + b64url(JSON.stringify({ v: 1, s: "R U", d: 1500, p: "none", m: "R U' x", t: [100, 120, 90] }));
  const rawBack = await decodeSharedSolve(rawLink);
  assert(rawBack);
  assert.deepEqual(rawBack.moves.map((m: MoveRecord) => m.timestampMs), [100, 220, 310]);
  assert.equal(rawBack.htmCount, 2);
  console.log("✔ 5. Raw format works");

  console.log("\nAll share tests passed!");
}

run().catch((e) => {
  console.error("Test error:", e);
  process.exit(1);
});
