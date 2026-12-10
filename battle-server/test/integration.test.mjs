import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { randomInt } from "node:crypto";
import { setTimeout as sleep } from "node:timers/promises";
import WebSocket from "ws";

// Keep failures attributable to a specific protocol step, without changing server logic.
const TEST_ORIGIN = "http://127.0.0.1:3000";

// Mirror keyboard input: invert the scramble using only quarter turns.
// A half turn is its own inverse and is sent as two identical key moves.
function inverseKeyboardMoves(scramble) {
  return scramble.trim().split(/\s+/).reverse().flatMap(token => {
    assert.match(token, /^[URFDLB](?:2|')?$/, `Unexpected scramble token: ${token}`);
    const face = token[0];
    if (token.endsWith("2")) return [face, face];
    return [token.endsWith("'") ? face : `${face}'`];
  });
}

function waitMessage(ws, label, predicate, timeout = 5000) {
  return new Promise((resolve, reject) => {
    const seen = [];
    function cleanup() {
      clearTimeout(timer);
      ws.off("message", onMessage);
      ws.off("close", onClose);
      ws.off("error", onError);
    }
    function fail(reason) {
      cleanup();
      reject(new Error(`${label}: ${reason}. Received: ${seen.join(" | ") || "none"}`));
    }
    function onClose(code, reason) { fail(`WebSocket closed (${code}: ${reason.toString()})`); }
    function onError(error) { fail(`WebSocket error: ${error.message}`); }
    function onMessage(buffer) {
      let msg;
      try { msg = JSON.parse(String(buffer)); } catch { return; }
      seen.push(`${msg.type}${msg.room?.phase ? `/${msg.room.phase}` : ""}${msg.message ? `: ${msg.message}` : ""}`);
      if (seen.length > 12) seen.shift();
      if (!predicate(msg)) return;
      cleanup();
      console.log(`[PASS] ${label}`);
      resolve(msg);
    }
    const timer = setTimeout(() => fail(`timed out after ${timeout} ms`), timeout);
    ws.on("message", onMessage);
    ws.on("close", onClose);
    ws.on("error", onError);
    if (ws.readyState !== WebSocket.OPEN) fail(`socket not open (state ${ws.readyState})`);
  });
}
function connect(url) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(url, { origin: TEST_ORIGIN, handshakeTimeout: 5000 });
    ws.once("open", () => resolve(ws));
    ws.once("error", reject);
  });
}
async function waitHealth(port) {
  for (let i=0; i<70; i++) {
    try {
      const res = await fetch(`http://127.0.0.1:${port}/health`);
      if (res.ok) return;
    } catch { /* not ready */ }
    await sleep(100);
  }
  throw new Error("server did not start");
}

test("guest multiplayer: create, join, both ready, verify solve, rematch", { timeout: 20000 }, async () => {
  const port = randomInt(22000, 54000);
  const server = spawn(process.execPath, ["server.mjs"], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), BATTLE_COUNTDOWN_MS: "150", ALLOWED_ORIGINS: TEST_ORIGIN },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const sockets = [];
  let serverOutput = "";
  server.stdout.on("data", chunk => { serverOutput = (serverOutput + chunk.toString()).slice(-12000); });
  server.stderr.on("data", chunk => { serverOutput = (serverOutput + chunk.toString()).slice(-12000); });
  server.on("error", error => { serverOutput += `\nSpawn error: ${error.message}`; });
  try {
    await waitHealth(port);
    console.log("[PASS] Server health");
    const url = `ws://127.0.0.1:${port}/ws`;
    const a = await connect(url); sockets.push(a);
    const welcome1 = waitMessage(a, "Create room / player 1 welcome", m => m.type === "welcome");
    a.send(JSON.stringify({ type: "create", name: "Player1" }));
    const first = await welcome1;
    assert.equal(first.room.phase, "lobby");
    assert.equal(first.room.scramble, ""); // same scramble hidden until both ready
    assert.equal(first.room.players.length, 1);

    const b = await connect(url); sockets.push(b);
    const welcome2 = waitMessage(b, "Join room / player 2 welcome", m => m.type === "welcome");
    b.send(JSON.stringify({ type: "join", code: first.code, name: "Player2" }));
    const second = await welcome2;
    assert.equal(second.room.players.length, 2);
    assert.equal(second.code, first.code);
    const c = await connect(url); sockets.push(c);
    const fullError = waitMessage(c, "Reject third player", m => m.type === "error");
    c.send(JSON.stringify({ type: "join", code: first.code, name: "Third" }));
    assert.match((await fullError).message, /full/);

    a.send(JSON.stringify({ type: "ready", ready: true }));
    const running1 = waitMessage(a, "Race start / player 1", m => m.type === "state" && m.room?.phase === "racing", 5000);
    const running2 = waitMessage(b, "Race start / player 2", m => m.type === "state" && m.room?.phase === "racing", 5000);
    b.send(JSON.stringify({ type: "ready", ready: true }));
    const [msg1, msg2] = await Promise.all([running1,running2]);
    assert.equal(msg1.room.scramble, msg2.room.scramble);
    const scramble = msg1.room.scramble;
    assert(scramble.split(" ").length === 20);

    const notSolved = waitMessage(a, "Reject unsolved cube", m => m.type === "error");
    a.send(JSON.stringify({ type: "finish", moves: ["R"] }));
    assert.match((await notSolved).message, /not solved/);

    const inverse = inverseKeyboardMoves(scramble);
    assert(inverse.every(move => /^[URFDLB]'?$/.test(move)), "Expected keyboard-compatible moves");
    console.log(`[PASS] Keyboard-compatible inverse (${inverse.length} moves)`);
    const state1 = waitMessage(a, "Verify player 1 solve", m => m.type === "state" && m.room?.players[0]?.finishedMs != null);
    const firstTimes = inverse.map((_, i) => i * 5);
    a.send(JSON.stringify({ type: "finish", moves: inverse, timestampsMs: firstTimes }));
    const firstDone = await state1;
    assert.equal(firstDone.room.players[0].moves, inverse.length);
    assert(firstDone.room.players[0].finishedMs >= 0);
    assert.equal(firstDone.room.players[0].replay, null, "Do not leak replay before the race ends");

    const finishState = waitMessage(a, "Verify player 2 solve / finish race", m => m.type === "state" && m.room?.phase === "finished");
    const secondTimes = inverse.map((_, i) => i * 6);
    b.send(JSON.stringify({ type: "finish", moves: inverse, timestampsMs: secondTimes }));
    const result = await finishState;
    assert.equal(result.room.phase, "finished");
    assert(result.room.players.every(p => p.finishedMs !== null));
    assert.deepEqual(result.room.players[0].replay.moves, inverse);
    assert.deepEqual(result.room.players[0].replay.timestampsMs, firstTimes);
    assert.deepEqual(result.room.players[1].replay.timestampsMs, secondTimes);

    const next = waitMessage(a, "Rematch / round 2", m => m.type === "state" && m.room?.round === 2);
    a.send(JSON.stringify({ type: "rematch", ready: true }));
    b.send(JSON.stringify({ type: "rematch", ready: true }));
    const rematch = await next;
    assert.equal(rematch.room.phase, "lobby");
    assert.equal(rematch.room.scramble, "");
    assert(rematch.room.players.every(p => p.replay === null));
  } catch (error) {
    console.error("Battle server output:\n" + (serverOutput || "(no output)"));
    throw error;
  } finally {
    sockets.forEach(s => s.close());
    server.kill();
  }
});

test("race time limit of an old round must not end a rematch that is still running", { timeout: 20000 }, async () => {
  const port = randomInt(22000, 54000);
  const LIMIT_MS = 2000;
  const server = spawn(process.execPath, ["server.mjs"], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), BATTLE_COUNTDOWN_MS: "100", BATTLE_RACE_LIMIT_MS: String(LIMIT_MS), ALLOWED_ORIGINS: TEST_ORIGIN },
    stdio: ["ignore", "pipe", "pipe"],
  });
  const sockets = [];
  try {
    await waitHealth(port);
    const url = `ws://127.0.0.1:${port}/ws`;
    const a = await connect(url); sockets.push(a);
    const w1 = waitMessage(a, "Create room", m => m.type === "welcome");
    a.send(JSON.stringify({ type: "create", name: "P1" }));
    const first = await w1;
    const b = await connect(url); sockets.push(b);
    const w2 = waitMessage(b, "Join room", m => m.type === "welcome");
    b.send(JSON.stringify({ type: "join", code: first.code, name: "P2" }));
    await w2;

    const racing1 = waitMessage(a, "Round 1 racing", m => m.type === "state" && m.room?.phase === "racing");
    a.send(JSON.stringify({ type: "ready", ready: true }));
    b.send(JSON.stringify({ type: "ready", ready: true }));
    const r1 = await racing1;
    const round1Start = Date.now();
    const inverse = inverseKeyboardMoves(r1.room.scramble);
    const times = inverse.map((_, i) => i * 5);
    const finished = waitMessage(a, "Round 1 finished", m => m.type === "state" && m.room?.phase === "finished");
    a.send(JSON.stringify({ type: "finish", moves: inverse, timestampsMs: times }));
    b.send(JSON.stringify({ type: "finish", moves: inverse, timestampsMs: times }));
    await finished;

    const round2 = waitMessage(a, "Round 2 lobby", m => m.type === "state" && m.room?.round === 2);
    a.send(JSON.stringify({ type: "rematch", ready: true }));
    b.send(JSON.stringify({ type: "rematch", ready: true }));
    await round2;
    // Round 2 starts late enough that round 1's time limit fires while round 2 is racing.
    await sleep(Math.max(0, round1Start + LIMIT_MS - 700 - Date.now()));
    const racing2 = waitMessage(a, "Round 2 racing", m => m.type === "state" && m.room?.phase === "racing" && m.room?.round === 2);
    a.send(JSON.stringify({ type: "ready", ready: true }));
    b.send(JSON.stringify({ type: "ready", ready: true }));
    await racing2;

    let prematureEnd = null;
    const watch = msg => {
      try { const m = JSON.parse(String(msg)); if (m.type === "state" && m.room?.phase === "finished") prematureEnd = m; } catch { /* ignore */ }
    };
    a.on("message", watch);
    // Past round 1's limit (it would fire ~700 ms from now) but well before round 2's own limit.
    await sleep(1200);
    a.off("message", watch);
    assert.equal(prematureEnd, null, "Round 1's timer must not DNF players of the running round 2");
    console.log("[PASS] Stale round timer ignored");
  } finally {
    sockets.forEach(s => s.close());
    server.kill();
  }
});

function recorder(ws) {
  const messages = [];
  ws.on("message", buffer => { try { messages.push(JSON.parse(String(buffer))); } catch { /* ignore */ } });
  return messages;
}

async function startRace(env = {}) {
  const port = randomInt(22000, 54000);
  const server = spawn(process.execPath, ["server.mjs"], {
    cwd: new URL("..", import.meta.url),
    env: { ...process.env, HOST: "127.0.0.1", PORT: String(port), BATTLE_COUNTDOWN_MS: "100", ALLOWED_ORIGINS: TEST_ORIGIN, ...env },
    stdio: ["ignore", "pipe", "pipe"],
  });
  await waitHealth(port);
  const url = `ws://127.0.0.1:${port}/ws`;
  const sockets = [];
  const a = await connect(url); sockets.push(a);
  const aMsgs = recorder(a);
  const w1 = waitMessage(a, "Create room", m => m.type === "welcome");
  a.send(JSON.stringify({ type: "create", name: "P1" }));
  const first = await w1;
  const b = await connect(url); sockets.push(b);
  const bMsgs = recorder(b);
  const w2 = waitMessage(b, "Join room", m => m.type === "welcome");
  b.send(JSON.stringify({ type: "join", code: first.code, name: "P2" }));
  const second = await w2;
  return { server, url, sockets, a, b, aMsgs, bMsgs, first, second, connectMore: connect };
}
async function goRacing(ctx) {
  const racing = waitMessage(ctx.b, "Racing", m => m.type === "state" && m.room?.phase === "racing");
  ctx.a.send(JSON.stringify({ type: "ready", ready: true }));
  ctx.b.send(JSON.stringify({ type: "ready", ready: true }));
  return racing;
}

test("live opponent cube: moves are relayed only to the opponent, validated and resumable", { timeout: 20000 }, async () => {
  const ctx = await startRace();
  const { a, b, aMsgs, bMsgs, first, second, url } = ctx;
  try {
    // Lobby: nothing is relayed.
    a.send(JSON.stringify({ type: "live", from: 0, moves: ["R"] }));
    await sleep(200);
    assert.equal(bMsgs.filter(m => m.type === "live").length, 0, "No live relay in the lobby");

    await goRacing(ctx);
    await sleep(50);
    a.send(JSON.stringify({ type: "live", from: 0, moves: ["R", "U'"] }));
    const got = await waitMessage(b, "Opponent receives live moves", m => m.type === "live");
    assert.deepEqual([got.playerId, got.from, got.moves], [first.playerId, 0, ["R", "U'"]]);
    assert.equal(got.round, 1);
    await sleep(100);
    assert.equal(aMsgs.filter(m => m.type === "live").length, 0, "Sender must not get its own moves back");

    // Gap: the server tells the sender where to resume and relays nothing.
    const before = bMsgs.filter(m => m.type === "live").length;
    const have = waitMessage(a, "Gap -> live_have", m => m.type === "live_have");
    a.send(JSON.stringify({ type: "live", from: 5, moves: ["F"] }));
    assert.equal((await have).have, 2);

    // Illegal tokens (even one in a batch) drop the whole batch.
    a.send(JSON.stringify({ type: "live", from: 2, moves: ["R", "Q"] }));
    a.send(JSON.stringify({ type: "live", from: 2, moves: ["<img>"] }));
    a.send(JSON.stringify({ type: "live", from: 2, moves: [] }));
    await sleep(150);
    assert.equal(bMsgs.filter(m => m.type === "live").length, before, "Invalid batches are not relayed");

    // Valid continuation is relayed.
    const next = waitMessage(b, "Continuation relayed", m => m.type === "live" && m.from === 2);
    a.send(JSON.stringify({ type: "live", from: 2, moves: ["F", "y"] }));
    assert.deepEqual((await next).moves, ["F", "y"]);

    // State broadcasts never carry the move list.
    const states = bMsgs.filter(m => m.type === "state");
    assert(states.length > 0);
    assert(states.every(m => m.room.players.every(p => p.replay === null && !("live" in p))), "No move leak through state");

    // Opponent reconnects: gets the full list so far.
    b.close();
    await sleep(100);
    const b2 = await connect(url); ctx.sockets.push(b2);
    const snapshot = waitMessage(b2, "Reconnect snapshot", m => m.type === "live");
    b2.send(JSON.stringify({ type: "resume", code: first.code, playerId: second.playerId, token: second.token }));
    const snap = await snapshot;
    assert.deepEqual([snap.playerId, snap.from, snap.moves], [first.playerId, 0, ["R", "U'", "F", "y"]]);

    // Explicit resync request returns the same snapshot.
    const again = waitMessage(b2, "live_sync", m => m.type === "live");
    b2.send(JSON.stringify({ type: "live_sync" }));
    assert.deepEqual((await again).moves, ["R", "U'", "F", "y"]);
  } finally {
    ctx.sockets.forEach(s => s.close());
    ctx.server.kill();
  }
});

test("live opponent cube: BATTLE_LIVE=off disables the relay", { timeout: 20000 }, async () => {
  const ctx = await startRace({ BATTLE_LIVE: "off" });
  try {
    await goRacing(ctx);
    ctx.a.send(JSON.stringify({ type: "live", from: 0, moves: ["R"] }));
    await sleep(250);
    assert.equal(ctx.bMsgs.filter(m => m.type === "live").length, 0);
  } finally {
    ctx.sockets.forEach(s => s.close());
    ctx.server.kill();
  }
});
