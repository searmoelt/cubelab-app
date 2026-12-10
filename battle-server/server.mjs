import http from "node:http";
import { randomBytes, randomInt, randomUUID, timingSafeEqual } from "node:crypto";
import { WebSocket, WebSocketServer } from "ws";
import { cube3x3x3 } from "cubing/puzzles";
import { Alg } from "cubing/alg";

// Standalone guest-only multiplayer server. No database or user accounts.
const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "0.0.0.0";
const ORIGINS = (process.env.ALLOWED_ORIGINS || "").split(",").map(x => x.trim()).filter(Boolean);
const ROOM_CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const ROOM_IDLE_MS = 30 * 60_000;
const REJOIN_GRACE_MS = 60_000;
const COUNTDOWN_MS = Number(process.env.BATTLE_COUNTDOWN_MS || 8000);
const RACE_LIMIT_MS = Number(process.env.BATTLE_RACE_LIMIT_MS || 5 * 60_000);
const MAX_MSG_SIZE = 30_000;
const MAX_MOVES = 700;
// Live opponent cube: during a race each player's moves are relayed to the OTHER player only.
// Set BATTLE_LIVE=off to disable the relay (the post-race replay is unaffected).
const LIVE_ENABLED = process.env.BATTLE_LIVE !== "off";
const LIVE_BATCH_MAX = 100;
const MAX_ROOMS = 1000;
const LEGAL_MOVE = /^(?:[URFDLBMESxyz]|[urfdlb]|[URFDLB]w)(?:2|')?$/;

const rooms = new Map();
const puzzlePromise = cube3x3x3.kpuzzle();

function nameClean(x) {
  return typeof x === "string" ? x.trim().slice(0, 20).replace(/[<>]/g, "") : "";
}
function codeClean(x) {
  return typeof x === "string" ? x.trim().toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6) : "";
}
function makeCode() {
  for (let tries = 0; tries < 100; tries++) {
    let code = "";
    for (let i = 0; i < 6; i++) code += ROOM_CHARS[randomInt(ROOM_CHARS.length)];
    if (!rooms.has(code)) return code;
  }
  throw new Error("Room code generation failed");
}
function makeScramble() {
  const faces = ["R", "L", "U", "D", "F", "B"];
  const mod = ["", "'", "2"];
  const axis = { R: 0, L: 0, U: 1, D: 1, F: 2, B: 2 };
  const arr = [];
  while (arr.length < 20) {
    const face = faces[randomInt(faces.length)];
    const prev = arr.at(-1)?.[0];
    const prev2 = arr.at(-2)?.[0];
    if (face === prev || (prev2 === face && axis[prev] === axis[face])) continue;
    arr.push(face + mod[randomInt(mod.length)]);
  }
  return arr.join(" ");
}
function safeSend(ws, msg) {
  if (ws?.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
}
function playerPublic(p, showReplay) {
  return {
    id: p.id,
    name: p.name,
    connected: Boolean(p.ws && p.ws.readyState === WebSocket.OPEN),
    ready: p.ready,
    moves: p.moves,
    finishedMs: p.finishedMs,
    rematchReady: p.rematchReady,
    dnf: p.dnf,
    // The verified replay (with timestamps) is never revealed before the whole race has ended.
    // Live moves are a separate, opt-out relay ("live" messages, see LIVE_ENABLED) and never part of state.
    replay: showReplay ? p.replay : null,
  };
}
function publicRoom(room) {
  return {
    code: room.code,
    phase: room.phase,
    round: room.round,
    scramble: room.phase === "lobby" ? "" : room.scramble,
    startsAt: room.startsAt,
    players: room.players.map(p => playerPublic(p, room.phase === "finished")),
  };
}
function broadcast(room) {
  const msg = { type: "state", room: publicRoom(room), serverNow: Date.now() };
  room.touched = Date.now();
  for (const p of room.players) safeSend(p.ws, msg);
}
function error(ws, message) { safeSend(ws, { type: "error", message }); }
function getOwner(ws) {
  const info = ws.member;
  if (!info) return null;
  const room = rooms.get(info.code);
  const player = room?.players.find(p => p.id === info.id && p.ws === ws);
  return player ? { room, player } : null;
}
function welcome(ws, room, player) {
  ws.member = { code: room.code, id: player.id };
  safeSend(ws, { type: "welcome", code: room.code, playerId: player.id, token: player.token, serverNow: Date.now(), room: publicRoom(room) });
}
// Send the opponent's moves so far (reconnect / gap recovery). Only while racing.
function sendLiveSnapshot(room, player) {
  if (!LIVE_ENABLED || room.phase !== "racing") return;
  const opponent = room.players.find(p => p.id !== player.id);
  if (!opponent) return;
  safeSend(player.ws, { type: "live", round: room.round, playerId: opponent.id, from: 0, moves: [...opponent.live] });
}
function attach(ws, room, player) {
  if (player.ws && player.ws !== ws) {
    player.ws.member = null;
    player.ws.close(4001, "Another session connected");
  }
  player.ws = ws;
  player.disconnectedAt = null;
  welcome(ws, room, player);
  broadcast(room);
  sendLiveSnapshot(room, player);
}
function resetRound(room) {
  room.round++;
  room.phase = "lobby";
  room.scramble = makeScramble();
  room.startsAt = null;
  room.startedAt = null;
  for (const p of room.players) {
    p.ready = false; p.finishedMs = null; p.moves = 0;
    p.dnf = false; p.rematchReady = false; p.finishing = false; p.replay = null; p.live = [];
  }
  broadcast(room);
}
// Timing is client telemetry. The server verifies the solution, but cannot independently
// authenticate each keyboard timestamp. Discard inconsistent telemetry rather than
// reporting misleading CFOP splits.
function validMoveTimeline(raw, movesLength, elapsedMs) {
  if (!Array.isArray(raw) || raw.length !== movesLength) return null;
  let previous = -1;
  const checked = [];
  for (const t of raw) {
    if (!Number.isSafeInteger(t) || t < previous || t < 0 || t > elapsedMs + 2000) return null;
    checked.push(t);
    previous = t;
  }
  return checked;
}
function markFinished(room, player, elapsedMs, htm, dnf = false) {
  player.finishedMs = dnf ? null : Math.max(1, Math.round(elapsedMs));
  player.dnf = dnf;
  player.moves = htm;
  player.finishing = false;
  if (room.players.every(p => p.finishedMs !== null || p.dnf)) room.phase = "finished";
  broadcast(room);
}
function timerRaceStart(room) {
  // Every start gets its own id so a timer from an earlier race (or an earlier, cancelled countdown)
  // can never finish or advance a newer one, e.g. a rematch that is still running.
  const startId = (room.startSeq = (room.startSeq ?? 0) + 1);
  room.phase = "countdown";
  room.startsAt = Date.now() + COUNTDOWN_MS;
  broadcast(room);
  setTimeout(() => {
    if (rooms.get(room.code) !== room || room.startSeq !== startId || room.phase !== "countdown") return;
    if (room.players.length !== 2 || room.players.some(p => p.ws?.readyState !== WebSocket.OPEN)) {
      room.phase = "lobby"; room.startsAt = null;
      for (const p of room.players) p.ready = false;
      broadcast(room); return;
    }
    room.phase = "racing";
    for (const p of room.players) p.live = [];
    broadcast(room);
    // Prevent abandoned battles lasting forever.
    setTimeout(() => {
      if (rooms.get(room.code) !== room || room.startSeq !== startId || room.phase !== "racing") return;
      for (const p of room.players) {
        if (p.finishedMs === null && !p.dnf) markFinished(room, p, 0, p.moves, true);
      }
    }, RACE_LIMIT_MS);
  }, COUNTDOWN_MS);
}
async function verifySolve(scramble, moves) {
  const kpuzzle = await puzzlePromise;
  const finalPattern = kpuzzle.defaultPattern().applyAlg(Alg.fromString([scramble, ...moves].join(" ")));
  return finalPattern.experimentalIsSolved({ ignorePuzzleOrientation: true, ignoreCenterOrientation: true });
}
function equalToken(a, b) {
  if (typeof a !== "string" || typeof b !== "string") return false;
  const ab = Buffer.from(a), bb = Buffer.from(b);
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

const server = http.createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "content-type": "application/json", "cache-control": "no-store" });
    res.end(JSON.stringify({ ok: true, service: "rubiks-battle", rooms: rooms.size }));
  } else {
    res.writeHead(404, { "content-type": "text/plain" }); res.end("Not Found");
  }
});
const wss = new WebSocketServer({ server, path: "/ws", maxPayload: MAX_MSG_SIZE, perMessageDeflate: false });

wss.on("connection", (ws, req) => {
  const origin = req.headers.origin;
  if (ORIGINS.length && (!origin || !ORIGINS.includes(origin))) {
    ws.close(1008, "Origin not allowed"); return;
  }
  ws.isAlive = true;
  ws.rateWindow = Date.now();
  ws.rateCount = 0;
  ws.on("pong", () => { ws.isAlive = true; });

  ws.on("message", async raw => {
    const rateNow = Date.now();
    if (rateNow - ws.rateWindow >= 1000) { ws.rateWindow = rateNow; ws.rateCount = 0; }
    ws.rateCount++;
    if (ws.rateCount > 80) { ws.close(1008, "Too many messages"); return; }
    if (raw.length > MAX_MSG_SIZE) { ws.close(1009, "Message too large"); return; }
    let msg;
    try { msg = JSON.parse(raw.toString()); } catch { error(ws, "Invalid data."); return; }
    if (!msg || typeof msg.type !== "string") { error(ws, "Invalid message."); return; }
    if (ws.member && ["create", "join", "resume"].includes(msg.type)) { error(ws, "Leave the current room first."); return; }

    if (msg.type === "create") {
      if (rooms.size >= MAX_ROOMS) { error(ws, "The server is at capacity."); return; }
      const name = nameClean(msg.name);
      if (!name) { error(ws, "Enter a player name."); return; }
      const code = makeCode();
      const player = { id: randomUUID(), token: randomBytes(24).toString("hex"), name, ws: null,
        ready: false, finishedMs: null, dnf: false, moves: 0, rematchReady: false, finishing: false, disconnectedAt: null, replay: null, live: [] };
      const room = { code, players: [player], round: 1, phase: "lobby", scramble: makeScramble(),
        startsAt: null, created: Date.now(), touched: Date.now() };
      rooms.set(code, room);
      attach(ws, room, player);
      return;
    }
    if (msg.type === "join") {
      const code = codeClean(msg.code), name = nameClean(msg.name);
      const room = rooms.get(code);
      if (!name) { error(ws, "Enter a player name."); return; }
      if (!room) { error(ws, "Room not found. Check the code."); return; }
      if (room.phase !== "lobby" || room.players.length !== 1) { error(ws, "The room is full or the race has started."); return; }
      const player = { id: randomUUID(), token: randomBytes(24).toString("hex"), name, ws: null,
        ready: false, finishedMs: null, dnf: false, moves: 0, rematchReady: false, finishing: false, disconnectedAt: null, replay: null, live: [] };
      room.players.push(player);
      attach(ws, room, player);
      return;
    }
    if (msg.type === "resume") {
      const room = rooms.get(codeClean(msg.code));
      const player = room?.players.find(p => p.id === msg.playerId && equalToken(p.token, msg.token));
      if (!room || !player) { error(ws, "Could not reconnect to the room."); return; }
      attach(ws, room, player);
      return;
    }

    const owned = getOwner(ws);
    if (!owned) { error(ws, "Join a room first."); return; }
    const { room, player } = owned;

    if (msg.type === "ready") {
      if (room.phase !== "lobby") return;
      player.ready = Boolean(msg.ready);
      if (room.players.length === 2 && room.players.every(p => p.ready && p.ws?.readyState === WebSocket.OPEN)) timerRaceStart(room);
      else broadcast(room);
    } else if (msg.type === "progress") {
      if (room.phase !== "racing" || player.finishedMs !== null || player.dnf) return;
      const count = msg.moves;
      if (!Number.isSafeInteger(count) || count < player.moves || count > MAX_MOVES) return;
      player.moves = count;
      broadcast(room);
    } else if (msg.type === "live") {
      // Append-only stream of this player's moves: { from, moves }. `from` must equal what the server
      // already has, otherwise the client is told where to resume (live_have).
      if (!LIVE_ENABLED || room.phase !== "racing" || player.finishedMs !== null || player.dnf) return;
      const { from, moves } = msg;
      if (!Number.isSafeInteger(from) || from < 0 || !Array.isArray(moves) || moves.length === 0 ||
          moves.length > LIVE_BATCH_MAX || !moves.every(m => typeof m === "string" && LEGAL_MOVE.test(m))) return;
      if (from !== player.live.length) {
        safeSend(ws, { type: "live_have", round: room.round, have: player.live.length });
        return;
      }
      if (player.live.length + moves.length > MAX_MOVES) return;
      player.live.push(...moves);
      for (const other of room.players) {
        if (other.id !== player.id) safeSend(other.ws, { type: "live", round: room.round, playerId: player.id, from, moves });
      }
    } else if (msg.type === "live_sync") {
      sendLiveSnapshot(room, player);
    } else if (msg.type === "finish") {
      if (room.phase !== "racing" || player.finishedMs !== null || player.dnf || player.finishing) return;
      const receivedAt = Date.now();
      const moves = msg.moves;
      if (!Array.isArray(moves) || moves.length > MAX_MOVES || !moves.every(m => typeof m === "string" && LEGAL_MOVE.test(m))) {
        error(ws, "The move record is invalid."); return;
      }
      player.finishing = true;
      try {
        const valid = await verifySolve(room.scramble, moves);
        if (!valid) { error(ws, "The cube is not solved: the result was not recorded."); player.finishing = false; return; }
        const htm = moves.filter(m => !/^[xyz]/.test(m)).length;
        // Store only a verified finished solve, scoped to this transient room/round.
        player.replay = {
          moves: [...moves],
          timestampsMs: validMoveTimeline(msg.timestampsMs, moves.length, receivedAt - room.startsAt),
        };
        markFinished(room, player, receivedAt - room.startsAt, htm);
      } catch {
        player.finishing = false; error(ws, "The move sequence could not be verified.");
      }
    } else if (msg.type === "dnf") {
      if (room.phase !== "racing" || player.finishedMs !== null || player.dnf) return;
      markFinished(room, player, 0, player.moves, true);
    } else if (msg.type === "rematch") {
      if (room.phase !== "finished") return;
      player.rematchReady = Boolean(msg.ready);
      if (room.players.length === 2 && room.players.every(p => p.rematchReady)) resetRound(room);
      else broadcast(room);
    } else if (msg.type === "leave") {
      const index = room.players.findIndex(p => p.id === player.id);
      room.players.splice(index, 1);
      ws.member = null;
      safeSend(ws, { type: "left" });
      if (room.players.length === 0) rooms.delete(room.code);
      else if (room.phase === "lobby") broadcast(room);
      else {
        // A departure from an active race ends the contest.
        for (const p of room.players) if (p.finishedMs === null && !p.dnf) markFinished(room, p, 0, p.moves, true);
        room.phase = "finished"; broadcast(room);
      }
    } else {
      error(ws, "Unknown command.");
    }
  });

  ws.on("close", () => {
    const owned = getOwner(ws);
    if (!owned) return;
    const { room, player } = owned;
    player.ws = null;
    player.disconnectedAt = Date.now();
    broadcast(room);
    const roundAtDisconnect = room.round;
    setTimeout(() => {
      if (rooms.get(room.code) !== room || room.round !== roundAtDisconnect || player.ws || !player.disconnectedAt || Date.now() - player.disconnectedAt < REJOIN_GRACE_MS) return;
      if (room.phase === "lobby") {
        room.players = room.players.filter(p => p.id !== player.id);
        if (room.players.length === 0) rooms.delete(room.code);
        else broadcast(room);
      } else if (room.phase === "racing") {
        if (player.finishedMs === null && !player.dnf) markFinished(room, player, 0, player.moves, true);
      }
    }, REJOIN_GRACE_MS + 100);
  });
});

const heartbeat = setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false; ws.ping();
  }
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (now - room.touched > ROOM_IDLE_MS) {
      for (const p of room.players) {
        safeSend(p.ws, { type: "error", message: "The room timed out." });
        if (p.ws) { p.ws.member = null; p.ws.close(1000, "Room expired"); }
      }
      rooms.delete(code);
    }
  }
}, 30_000);
heartbeat.unref();
server.listen(PORT, HOST, () => console.log(`Rubik Battle server listening at http://${HOST}:${PORT} (WS /ws)`));
