"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { TwistyPlayer } from "cubing/twisty";
import { startHintRefresh } from "@/lib/cubeAppearance";
import { adaptiveAnimation } from "@/lib/adaptiveCubeAnimation";
import { cube3x3x3 } from "cubing/puzzles";
import { Alg } from "cubing/alg";
import type { KPattern } from "cubing/kpuzzle";
import { isRotationMove } from "@/lib/cubeHelpers";
import { getKeyMap } from "@/lib/hotkeys";
import { BattlePostGame } from "@/components/BattlePostGame";
import { OpponentLiveCube } from "@/components/OpponentLiveCube";
import { reconcileLive } from "@/lib/battleLive";
import { formatDuration } from "@/lib/formatTime";

type Phase = "lobby" | "countdown" | "racing" | "finished";
type Camera = "front" | "angled" | "top";
type BattleReplay = { moves: string[]; timestampsMs: number[] | null };
type PublicPlayer = {
  id: string;
  name: string;
  connected: boolean;
  ready: boolean;
  moves: number;
  finishedMs: number | null;
  dnf: boolean;
  rematchReady: boolean;
  replay?: BattleReplay | null;
};
type BattleRoom = {
  code: string;
  phase: Phase;
  round: number;
  scramble: string;
  startsAt: number | null;
  players: PublicPlayer[];
};
type Member = { code: string; playerId: string; token: string };
type ServerMessage = {
  type: "welcome" | "state" | "error" | "left" | "live" | "live_have";
  round?: number;
  from?: number;
  moves?: string[];
  have?: number;
  room?: BattleRoom;
  code?: string;
  playerId?: string;
  token?: string;
  serverNow?: number;
  message?: string;
};

const CAMERAS: Record<Camera, { text: string; lat: number; lon: number }> = {
  front: { text: "Front", lat: 28, lon: 0 },
  angled: { text: "Slight Angle", lat: 25, lon: 22 },
  top: { text: "Top", lat: 38, lon: 0 },
};

function formatMs(ms: number | null | undefined) {
  if (ms == null) return "—";
  return formatDuration(ms, 2, true);
}
const SHOW_OPP_KEY = "rubik_battle_show_opp_v1";
const LIVE_FLUSH_MS = 60;
const LIVE_BATCH_MAX = 100;
function sessionKey(code: string) { return `rubik_battle_session_v1_${code}`; }
function movesKey(code: string, round: number) { return `rubik_battle_moves_v1_${code}_${round}`; }
function timesKey(code: string, round: number) { return `rubik_battle_move_times_v2_${code}_${round}`; }
function getWsUrl(): string | null {
  const configured = process.env.NEXT_PUBLIC_BATTLE_WS_URL?.trim();
  if (configured) return configured;
  if (typeof window === "undefined") return null;
  if (window.location.protocol === "https:") return null;
  return `ws://${window.location.hostname}:8787/ws`;
}

export default function BattlePage() {
  const cubeContainerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<TwistyPlayer | null>(null);
  const appearanceCleanupRef = useRef<(() => void) | null>(null);
  const refreshAppearance = useCallback((player: TwistyPlayer) => {
    appearanceCleanupRef.current?.();
    appearanceCleanupRef.current = startHintRefresh(player, () => playerRef.current === player);
  }, []);
  const patternRef = useRef<KPattern | null>(null);
  const wsRef = useRef<WebSocket | null>(null);
  const roomRef = useRef<BattleRoom | null>(null);
  const idRef = useRef<string>("");
  const movesRef = useRef<string[]>([]);
  const moveTimesRef = useRef<number[]>([]);
  const finishingRef = useRef<boolean>(false);
  const queueRef = useRef<string[]>([]);
  const queueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const queueActiveRef = useRef(false);
  const clockOffsetRef = useRef(0);
  // Live opponent cube: the opponent's moves (only grows) and the number of moves we sent to the server.
  const oppMovesRef = useRef<string[]>([]);
  const oppRoundRef = useRef(0);
  const liveSentRef = useRef(0);
  const liveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [name, setName] = useState("Guest");
  const [joinCode, setJoinCode] = useState("");
  const [room, setRoom] = useState<BattleRoom | null>(null);
  const [myId, setMyId] = useState("");
  const [connected, setConnected] = useState(false);
  const [connecting, setConnecting] = useState(false);
  const [errorText, setErrorText] = useState("");
  const [camera, setCamera] = useState<Camera>("top");
  const [localMoves, setLocalMoves] = useState(0);
  // Fixed initial value: the real clock is not read during prerender.
  const [nowServer, setNowServer] = useState(0);
  const [copied, setCopied] = useState(false);
  const [oppMoves, setOppMoves] = useState<string[]>([]);
  const [showOpp, setShowOpp] = useState(true);

  useEffect(() => {
    roomRef.current = room;
    idRef.current = myId;
  }, [room, myId]);

  const send = useCallback((data: object) => {
    if (wsRef.current?.readyState === WebSocket.OPEN) wsRef.current.send(JSON.stringify(data));
  }, []);

  /** Sends the moves not yet sent to the server so they can be relayed to the opponent (at most LIVE_BATCH_MAX). */
  const flushLive = useCallback(function flushLive() {
    if (liveTimerRef.current) { clearTimeout(liveTimerRef.current); liveTimerRef.current = null; }
    const ws = wsRef.current;
    const moves = movesRef.current;
    if (ws?.readyState !== WebSocket.OPEN || liveSentRef.current >= moves.length) return;
    const from = liveSentRef.current;
    const batch = moves.slice(from, from + LIVE_BATCH_MAX);
    ws.send(JSON.stringify({ type: "live", from, moves: batch }));
    liveSentRef.current = from + batch.length;
    if (liveSentRef.current < moves.length) liveTimerRef.current = setTimeout(flushLive, LIVE_FLUSH_MS);
  }, []);
  const scheduleLive = useCallback(() => {
    if (!liveTimerRef.current) liveTimerRef.current = setTimeout(flushLive, LIVE_FLUSH_MS);
  }, [flushLive]);

  /** Appends the opponent moves from the server to the list; if a chunk is missing it asks for the full list. */
  const applyLive = useCallback((ws: WebSocket, msg: ServerMessage) => {
    const current = roomRef.current;
    if (!current || msg.round !== current.round || msg.playerId === idRef.current) return;
    if (!Array.isArray(msg.moves) || typeof msg.from !== "number") return;
    if (oppRoundRef.current !== msg.round) { oppRoundRef.current = msg.round; oppMovesRef.current = []; }
    const result = reconcileLive(oppMovesRef.current, msg.from, msg.moves);
    if (result.kind === "gap") {
      if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify({ type: "live_sync" }));
    } else if (result.kind === "append" || result.kind === "reset") {
      oppMovesRef.current = result.next;
      setOppMoves(result.next);
    }
  }, []);

  const connect = useCallback((action: object) => {
    const wsUrl = getWsUrl();
    if (!wsUrl) {
      setErrorText("NEXT_PUBLIC_BATTLE_WS_URL (wss://...) must be set for an HTTPS deployment.");
      return;
    }
    if (
  wsRef.current &&
  (wsRef.current.readyState === WebSocket.OPEN ||
    wsRef.current.readyState === WebSocket.CONNECTING)
) {
      wsRef.current.close();
    }
    setConnecting(true);
    setErrorText("");
    let ws: WebSocket;
    try { ws = new WebSocket(wsUrl); }
    catch { setConnecting(false); setErrorText("The WebSocket address is invalid."); return; }
    wsRef.current = ws;
    ws.onopen = () => {
      if (wsRef.current !== ws) return;
      setConnected(true);
      setConnecting(false);
      ws.send(JSON.stringify(action));
    };
    ws.onmessage = event => {
      if (wsRef.current !== ws) return;
      let msg: ServerMessage;
      try { msg = JSON.parse(String(event.data)) as ServerMessage; }
      catch { return; }
      if (msg.type === "error") {
        setErrorText(msg.message || "The server rejected the request.");
        finishingRef.current = false;
        setConnecting(false);
        return;
      }
      if (msg.type === "welcome" && msg.room && msg.code && msg.playerId && msg.token) {
        clockOffsetRef.current = (msg.serverNow || Date.now()) - Date.now();
        setNowServer(Date.now() + clockOffsetRef.current);
        const member: Member = { code: msg.code, playerId: msg.playerId, token: msg.token };
        sessionStorage.setItem(sessionKey(msg.code), JSON.stringify(member));
        setMyId(msg.playerId);
        idRef.current = msg.playerId;
        setJoinCode(msg.code);
        setRoom(msg.room);
        roomRef.current = msg.room;
        setErrorText("");
        window.history.replaceState(null, "", `/battle?room=${encodeURIComponent(msg.code)}`);
        // After reconnecting, resend from the start to sync with the server's move list (a live_have reply comes if they mismatch).
        if (msg.room.phase === "racing") { liveSentRef.current = 0; flushLive(); }
      } else if (msg.type === "state" && msg.room) {
        setRoom(msg.room);
        roomRef.current = msg.room;
      } else if (msg.type === "live") {
        applyLive(ws, msg);
      } else if (msg.type === "live_have") {
        if (msg.round === roomRef.current?.round && typeof msg.have === "number" && msg.have <= movesRef.current.length) {
          liveSentRef.current = msg.have;
          flushLive();
        }
      } else if (msg.type === "left") {
        setRoom(null);
        roomRef.current = null;
        setMyId("");
        setConnected(false);
        window.history.replaceState(null, "", "/battle");
        ws.close();
      }
    };
    ws.onerror = () => {
      if (wsRef.current !== ws) return;
      setErrorText("Could not connect. Is the Battle server running?");
    };
    ws.onclose = () => {
      if (wsRef.current !== ws) return;
      setConnected(false);
      setConnecting(false);
      if (roomRef.current) setErrorText("The connection was lost. You can return to the room with 'Reconnect'.");
    };
  }, [applyLive, flushLive]);

  useEffect(() => {
    const storedName = localStorage.getItem("rubik_battle_guest_name");
    if (storedName) setName(storedName);
    if (localStorage.getItem(SHOW_OPP_KEY) === "0") setShowOpp(false);
    const code = new URLSearchParams(window.location.search).get("room")?.toUpperCase() || "";
    setJoinCode(code);
    if (!code) return;
    try {
      const saved = sessionStorage.getItem(sessionKey(code));
      if (!saved) return;
      const member = JSON.parse(saved) as Member;
      if (member.code === code && member.playerId && member.token) connect({ type: "resume", ...member });
    } catch { /* Expired or malformed session */ }
  }, [connect]);

  useEffect(() => () => {
    wsRef.current?.close();
    if (queueTimerRef.current) clearTimeout(queueTimerRef.current);
    if (liveTimerRef.current) clearTimeout(liveTimerRef.current);
  }, []);

  const startCreateOrJoin = (kind: "create" | "join") => {
    const clean = name.trim().slice(0, 20);
    if (!clean) { setErrorText("Enter a player name first."); return; }
    localStorage.setItem("rubik_battle_guest_name", clean);
    if (kind === "join" && joinCode.trim().length !== 6) {
      setErrorText("Enter the 6-character room code."); return;
    }
    connect(kind === "create" ? { type: "create", name: clean } : {
      type: "join", code: joinCode.toUpperCase(), name: clean,
    });
  };

  const reconnect = () => {
    if (!room) return;
    try {
      const saved = sessionStorage.getItem(sessionKey(room.code));
      if (!saved) { setErrorText("No reconnection info was found in this tab."); return; }
      const member = JSON.parse(saved) as Member;
      connect({ type: "resume", ...member });
    } catch { setErrorText("The reconnection info is invalid."); }
  };

  const leave = () => {
    if (room) sessionStorage.removeItem(sessionKey(room.code));
    send({ type: "leave" });
    wsRef.current?.close();
    wsRef.current = null;
    setConnected(false);
    setRoom(null);
    roomRef.current = null;
    setMyId("");
    setJoinCode("");
    setErrorText("");
    window.history.replaceState(null, "", "/battle");
  };

  const drainVisual = useCallback(function drainVisual() {
    const next = queueRef.current.shift();
    if (!next) {
      queueActiveRef.current = false;
      queueTimerRef.current = null;
      if (playerRef.current) playerRef.current.tempoScale = 3.6;
      return;
    }
    const { tempo, spacingMs } = adaptiveAnimation(3.6, isRotationMove(next) ? 65 : 28, queueRef.current.length);
    if (playerRef.current) {
      playerRef.current.tempoScale = tempo;
      playerRef.current.experimentalAddMove(next);
    }
    queueTimerRef.current = setTimeout(drainVisual, spacingMs);
  }, []);

  // Cube DOM is created only after the room has been joined.
  useEffect(() => {
    if (!room?.code || !cubeContainerRef.current) return;
    const player = new TwistyPlayer({
      puzzle: "3x3x3", visualization: "3D", controlPanel: "none", background: "none",
      hintFacelets: "floating", cameraLongitude: CAMERAS.top.lon,
      cameraLatitude: CAMERAS.top.lat, cameraDistance: 4.5, tempoScale: 3.6,
      experimentalSetupAlg: "", alg: "",
    });
    const el = cubeContainerRef.current;
    el.appendChild(player);
    player.style.width = "100%";
    player.style.height = "100%";
    playerRef.current = player;
    refreshAppearance(player);
    setCamera("top");
    return () => {
      appearanceCleanupRef.current?.();
      appearanceCleanupRef.current = null;
      playerRef.current = null;
      if (queueTimerRef.current) clearTimeout(queueTimerRef.current);
      queueRef.current = [];
      queueActiveRef.current = false;
      player.remove();
    };
  }, [room?.code, refreshAppearance]);

  // Shared scramble and round changes reset the local cube, without affecting normal solve records.
  useEffect(() => {
    if (!room) return;
    let cancelled = false;
    const setup = async () => {
      queueRef.current = [];
      queueActiveRef.current = false;
      if (queueTimerRef.current) clearTimeout(queueTimerRef.current);
      queueTimerRef.current = null;
      if (playerRef.current) playerRef.current.tempoScale = 3.6;
      finishingRef.current = false;
      const rawMoves = sessionStorage.getItem(movesKey(room.code, room.round));
      let restored: string[] = [];
      if (rawMoves) {
        try {
          const parsed = JSON.parse(rawMoves);
          if (Array.isArray(parsed) && parsed.every(x => typeof x === "string")) restored = parsed;
        } catch { /* corrupt local state */ }
      }
      // Starting a new lobby should always start from a clean scramble.
      if (room.phase === "lobby" && room.players.every(p => !p.ready)) {
        restored = [];
        sessionStorage.removeItem(movesKey(room.code, room.round));
      }
      movesRef.current = restored;
      // New round: the opponent moves are reset (moves already received for the same round are kept).
      if (oppRoundRef.current !== room.round) {
        oppRoundRef.current = room.round;
        oppMovesRef.current = [];
        setOppMoves([]);
      }
      // Live sending to the server is resynced from the start (the server reports what it has with live_have).
      liveSentRef.current = 0;
      if (liveTimerRef.current) { clearTimeout(liveTimerRef.current); liveTimerRef.current = null; }
      let restoredTimes: number[] = [];
      try {
        const parsed = JSON.parse(sessionStorage.getItem(timesKey(room.code, room.round)) || "[]");
        if (Array.isArray(parsed) && parsed.length === restored.length &&
            parsed.every(x => Number.isSafeInteger(x) && x >= 0)) restoredTimes = parsed;
      } catch { /* Missing earlier timing data */ }
      if (restored.length === 0) sessionStorage.removeItem(timesKey(room.code, room.round));
      moveTimesRef.current = restoredTimes;
      setLocalMoves(restored.filter(m => !isRotationMove(m)).length);
      const player = playerRef.current;
      if (player) {
        player.experimentalSetupAlg = room.scramble;
        player.alg = restored.join(" ");
        refreshAppearance(player);
      }
      if (!room.scramble) { patternRef.current = null; return; }
      try {
        const kpuzzle = await cube3x3x3.kpuzzle();
        const pattern = kpuzzle.defaultPattern().applyAlg(Alg.fromString([room.scramble, ...restored].join(" ")));
        if (!cancelled) {
          patternRef.current = pattern;
          if (restored.length > 0 && room.phase === "racing") flushLive();
        }
      } catch { if (!cancelled) setErrorText("The cube state could not be prepared."); }
    };
    patternRef.current = null;
    void setup();
    return () => { cancelled = true; };
    // Intentionally only reset after a round / scramble change, not after progress events.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room?.code, room?.round, room?.scramble, refreshAppearance]);

  useEffect(() => {
    const timer = setInterval(() => setNowServer(Date.now() + clockOffsetRef.current), 40);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      const currentRoom = roomRef.current;
      const player = currentRoom?.players.find(p => p.id === idRef.current);
      if (!currentRoom || currentRoom.phase !== "racing" || !player || player.finishedMs !== null || player.dnf || finishingRef.current) return;
      if (wsRef.current?.readyState !== WebSocket.OPEN) return;
      if (e.code === "Escape") {
        e.preventDefault();
        send({ type: "dnf" });
        return;
      }
      const move = getKeyMap()[e.code];
      if (!move) {
        if (e.code === "Space") e.preventDefault();
        return;
      }
      e.preventDefault();
      const old = patternRef.current;
      if (!old) return;
      try {
        // Logical cube state changes immediately; animation is visual-only.
        const next = old.applyMove(move);
        patternRef.current = next;
        movesRef.current.push(move);
        // Relative to the shared server start. Informational timing, not authoritative scoring.
        moveTimesRef.current.push(Math.max(0, Math.round(Date.now() + clockOffsetRef.current - (currentRoom.startsAt || 0))));
        sessionStorage.setItem(movesKey(currentRoom.code, currentRoom.round), JSON.stringify(movesRef.current));
        sessionStorage.setItem(timesKey(currentRoom.code, currentRoom.round), JSON.stringify(moveTimesRef.current));
        const count = movesRef.current.filter(m => !isRotationMove(m)).length;
        setLocalMoves(count);
        queueRef.current.push(move);
        if (!queueActiveRef.current) { queueActiveRef.current = true; drainVisual(); }
        if (count % 3 === 0) send({ type: "progress", moves: count });
        scheduleLive();
        if (next.experimentalIsSolved({ ignorePuzzleOrientation: true, ignoreCenterOrientation: true })) {
          finishingRef.current = true;
          flushLive(); // So the last moves reach the opponent's screen before the finish message.
          send({ type: "finish", moves: movesRef.current, timestampsMs: moveTimesRef.current });
        }
      } catch { setErrorText("This move could not be processed."); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [drainVisual, send, scheduleLive, flushLive]);

  const setCameraPreset = (preset: Camera) => {
    setCamera(preset);
    if (playerRef.current) {
      playerRef.current.cameraLatitude = CAMERAS[preset].lat;
      playerRef.current.cameraLongitude = CAMERAS[preset].lon;
    }
  };

  const toggleShowOpp = () => {
    setShowOpp(prev => {
      const next = !prev;
      try { localStorage.setItem(SHOW_OPP_KEY, next ? "1" : "0"); } catch { /* storage unavailable */ }
      return next;
    });
  };

  const share = async () => {
    if (!room) return;
    const link = `${window.location.origin}/battle?room=${room.code}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch { setErrorText("The link could not be copied. You can copy the address yourself."); }
  };

  const me = room?.players.find(p => p.id === myId);
  const opponent = room?.players.find(p => p.id !== myId);
  const elapsed = room?.startsAt && room.phase !== "lobby"
    ? Math.max(0, nowServer - room.startsAt) : 0;
  const myDisplayTime = me?.finishedMs !== null && me?.finishedMs !== undefined
    ? me.finishedMs : me?.dnf ? null : elapsed;
  const othersFinished = room?.players.filter(p => p.finishedMs !== null || p.dnf) || [];
  const winner = room?.phase === "finished"
    ? [...(room?.players || [])].filter(p => p.finishedMs !== null).sort((a,b) => (a.finishedMs || 0) - (b.finishedMs || 0))[0]
    : null;
  const countdown = room?.phase === "countdown" && room.startsAt ? Math.max(0, Math.ceil((room.startsAt - nowServer) / 1000)) : null;

  return (
    <main className="min-h-screen bg-zinc-950 text-zinc-100 px-4 py-8 md:px-8">
      <div className="mx-auto max-w-6xl space-y-5">
        <header className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-3xl font-bold">1v1 Battle</h1>
            <p className="mt-1 text-sm text-zinc-400">Race against your friend with the same scramble.</p>
          </div>
        </header>

        {errorText && <p role="alert" className="rounded-xl border border-amber-800 bg-amber-950/30 p-3 text-sm text-amber-300">{errorText}</p>}

        {!room ? (
          <section className="mx-auto max-w-xl rounded-2xl border border-zinc-800 bg-zinc-900/80 p-6 space-y-5">
            <h2 className="text-xl font-semibold">Race your friend</h2>
            <p className="text-sm text-zinc-400">Enter your player name and create a room or join your friend.</p>
            <label className="block space-y-1 text-sm text-zinc-300">
              <span>Player name</span>
              <input maxLength={20} value={name} onChange={e => setName(e.target.value)} className="w-full rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 outline-none focus:border-emerald-500" placeholder="Player name" />
            </label>
            <button disabled={connecting} onClick={() => startCreateOrJoin("create")} className="w-full rounded-lg bg-emerald-500 px-4 py-3 font-semibold text-zinc-950 hover:bg-emerald-400 disabled:opacity-50">Create a new room</button>
            <div className="border-t border-zinc-700 pt-4 space-y-2">
              <label className="block text-sm text-zinc-300" htmlFor="battle-code">Your friend&apos;s room code</label>
              <div className="flex gap-2">
                <input id="battle-code" maxLength={6} value={joinCode} onChange={e => setJoinCode(e.target.value.toUpperCase())} className="min-w-0 flex-1 rounded-lg border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono uppercase tracking-widest outline-none focus:border-emerald-500" placeholder="ABC123" />
                <button disabled={connecting} onClick={() => startCreateOrJoin("join")} className="rounded-lg border border-emerald-700 px-4 py-2 font-semibold text-emerald-300 hover:bg-emerald-950 disabled:opacity-50">Join room</button>
              </div>
            </div>
            <p className="text-xs text-zinc-400">Rooms are temporary.</p>
          </section>
        ) : (
          <>
            <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <div className="text-xs text-zinc-400">Room code · Round {room.round}</div>
                  <div className="font-mono text-2xl font-bold tracking-widest text-emerald-300">{room.code}</div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button onClick={share} className="rounded-lg border border-zinc-700 px-3 py-2 text-sm hover:bg-zinc-800">{copied ? "Copied ✓" : "Copy invite link"}</button>
                  <button onClick={leave} className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-800">Leave room</button>
                </div>
              </div>
              <div className="break-all font-mono text-sm text-zinc-300">{room.scramble || "The scramble will be revealed at the same time once both players are ready."}</div>
              {!connected && (
                <button disabled={connecting} onClick={reconnect} className="rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-zinc-950 disabled:opacity-50">Reconnect</button>
              )}
            </section>

            <div className="grid gap-4 md:grid-cols-[minmax(0,1.8fr)_minmax(270px,1fr)]">
              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4">
                <div className="flex items-center justify-between gap-3">
                  <h2 className="font-semibold">Your cube</h2>
                  <div className="flex flex-wrap gap-1 text-xs">
                    {(Object.keys(CAMERAS) as Camera[]).map(k => (
                      <button key={k} onClick={() => setCameraPreset(k)} className={`rounded-md px-2 py-1 ${camera === k ? "bg-emerald-600 text-white" : "bg-zinc-800 text-zinc-300"}`}>{CAMERAS[k].text}</button>
                    ))}
                  </div>
                </div>
                <div className="relative mt-2 h-[330px] w-full md:h-[465px]">
                  <div ref={cubeContainerRef} className="h-full w-full" />
                  {countdown !== null && (
                    <div className="absolute inset-0 flex items-center justify-center bg-zinc-950/55 text-7xl font-black text-white pointer-events-none">{countdown || "GO"}</div>
                  )}
                </div>
                <div className="mt-1 text-center">
                  <div className="font-mono text-4xl font-semibold tabular-nums text-emerald-300">{me?.dnf ? "DNF" : formatMs(myDisplayTime)}</div>
                  <p className="mt-2 text-xs text-zinc-400">{room.phase === "racing" && me?.finishedMs == null && !me?.dnf ? "Solve with the keyboard · Esc = DNF" : "Same csTimer keys as the home page · The race starts when the shared inspection time ends"}</p>
                </div>
              </section>

              <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 space-y-4">
                {opponent && room.scramble && room.phase !== "lobby" && (
                  <div className="rounded-xl border border-zinc-700/80 bg-zinc-950/70 p-3">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="min-w-0 truncate text-sm font-semibold">Opponent&apos;s cube · {opponent.name}</h3>
                      <button type="button" onClick={toggleShowOpp} aria-pressed={showOpp} className="shrink-0 rounded-md border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800">
                        {showOpp ? "Hide" : "Show"}
                      </button>
                    </div>
                    {showOpp ? (
                      <div className="mt-2 h-[190px] w-full">
                        <OpponentLiveCube scramble={room.scramble} moves={oppMoves} />
                      </div>
                    ) : (
                      <p className="mt-2 text-xs text-zinc-400">The opponent&apos;s cube is hidden.</p>
                    )}
                    <p className="mt-1 text-[11px] leading-4 text-zinc-400">The opponent&apos;s moves are mirrored live during the race; you show the same to your opponent.</p>
                  </div>
                )}
                <h2 className="text-lg font-semibold">Players</h2>
                {[me, opponent].filter((x): x is PublicPlayer => Boolean(x)).map(p => (
                  <div key={p.id} className="rounded-xl border border-zinc-700/80 bg-zinc-950/70 p-4 space-y-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold">{p.name}{p.id === myId ? " (You)" : ""}</span>
                      <span className={`text-xs ${p.connected ? "text-emerald-300" : "text-amber-300"}`}>{p.connected ? "Connected" : "Disconnected"}</span>
                    </div>
                    <p className="font-mono text-2xl">{p.dnf ? "DNF" : p.finishedMs === null ? room.phase === "lobby" ? p.ready ? "Ready" : "Waiting" : room.phase === "countdown" ? "Getting ready" : "Solving" : formatMs(p.finishedMs)}</p>
                    <p className="text-xs text-zinc-400">Moves: {p.id === myId ? Math.max(localMoves, p.moves) : p.moves}</p>
                  </div>
                ))}
                {!opponent && <p className="text-sm text-zinc-400">Waiting for an opponent. Send the invite link to your friend.</p>}
                {room.phase === "lobby" && (
                  <button disabled={!connected} onClick={() => send({ type: "ready", ready: !me?.ready })} className={`w-full rounded-xl px-4 py-3 font-semibold disabled:opacity-50 ${me?.ready ? "bg-amber-600 text-white" : "bg-emerald-500 text-zinc-950"}`}>{me?.ready ? "Cancel ready" : "I'm ready"}</button>
                )}
                {room.phase === "finished" && (
                  <>
                    <div className="rounded-lg border border-emerald-800/60 bg-emerald-950/20 p-3">
                      <p className="text-sm text-zinc-400">Winner</p>
                      <p className="text-xl font-semibold text-emerald-300">{winner?.name || "Draw / DNF"}</p>
                    </div>
                    <button disabled={!connected} onClick={() => send({ type: "rematch", ready: !me?.rematchReady })} className="w-full rounded-xl bg-emerald-500 px-4 py-3 font-semibold text-zinc-950 disabled:opacity-50">{me?.rematchReady ? "Waiting for rematch (cancel)" : "I want a rematch"}</button>
                  </>
                )}
                {room.phase === "racing" && me?.finishedMs !== null && !me?.dnf && <p className="text-sm text-emerald-300">Cube solved! Waiting for your opponent to finish.</p>}
                {room.phase === "racing" && othersFinished.length === 1 && <p className="text-xs text-zinc-400">The result is final once the other player finishes.</p>}
              </section>
            </div>
            {room.phase === "finished" && (
              <BattlePostGame key={`${room.code}-${room.round}`} room={room} meId={myId} />
            )}
            <p className="text-xs text-zinc-400">Times are measured on the server and may include network latency.</p>
          </>
        )}
      </div>
    </main>
  );
}
