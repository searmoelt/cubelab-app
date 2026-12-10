"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { TwistyPlayer } from "cubing/twisty";
import { X } from "lucide-react";
import { adaptiveAnimation } from "@/lib/adaptiveCubeAnimation";
import { getKeyMap } from "@/lib/hotkeys";
import { buildHighlightMask, goalReached, htmOf, invertMove, isRotationToken } from "@/lib/f2lCase";
import type { CaseSetup } from "@/lib/f2lCase";
import { formatDuration } from "@/lib/formatTime";

const REPS = 5;
type Rep = { ms: number; htm: number };

/** On the keyboard U2 = pressing U twice; merges consecutive turns of the same face and counts HTM. */
function typedHtm(moves: readonly string[]): number {
  let count = 0, prev = "", quarter = 0;
  const flush = () => { if (prev && quarter % 4 !== 0) count++; prev = ""; quarter = 0; };
  for (const m of moves) {
    if (isRotationToken(m)) { flush(); continue; }
    const turns = m.endsWith("'") ? 3 : m.endsWith("2") ? 2 : 1;
    if (m[0] !== prev) { flush(); prev = m[0]; }
    quarter += turns;
  }
  flush();
  return count;
}

/** Expands half turns such as U2 in the algorithm into the form typed on the keyboard (U U); returns how many key presses each token corresponds to. */
function expandForTyping(algorithm: readonly string[]): { flat: string[]; ends: number[] } {
  const flat: string[] = [], ends: number[] = [];
  for (const m of algorithm) {
    if (m.endsWith("2")) flat.push(m[0], m[0]); else flat.push(m);
    ends.push(flat.length);
  }
  return { flat, ends };
}

const secs = (ms: number) => formatDuration(ms);

/**
 * Mode for practicing an F2L case over and over with the keyboard. The cube is set to the case's STARTING state; the user
 * solves the target (with the same csTimer keys as the home page). Target: Cross + target slot + protected slots solved.
 * The recommended algorithm is shown as a hint, but reaching the target another way also counts.
 */
export function F2lPractice({
  setup, algorithm, title, onClose,
}: {
  setup: CaseSetup;
  algorithm: readonly string[];
  title: string;
  onClose: () => void;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<TwistyPlayer | null>(null);
  const patternRef = useRef(setup.rawStart);
  const movesRef = useRef<string[]>([]);
  const startRef = useRef<number | null>(null);
  const lockedRef = useRef(false);
  const queueRef = useRef<string[]>([]);
  const queueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const resetTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const repsRef = useRef<Rep[]>([]);

  const [typed, setTyped] = useState<string[]>([]);
  const [reps, setReps] = useState<Rep[]>([]);
  const [showAlg, setShowAlg] = useState(true);
  const [flash, setFlash] = useState<"" | "ok">("");

  const targetHtm = htmOf(algorithm);

  const drain = useCallback(function drain() {
    const player = playerRef.current;
    const next = queueRef.current.shift();
    if (!player || !next) {
      queueTimerRef.current = null;
      if (player) player.tempoScale = 3.6;
      return;
    }
    const { tempo, spacingMs } = adaptiveAnimation(3.6, isRotationToken(next) ? 65 : 28, queueRef.current.length);
    player.tempoScale = tempo;
    player.experimentalAddMove(next);
    queueTimerRef.current = setTimeout(drain, spacingMs);
  }, []);

  const resetAttempt = useCallback(() => {
    if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
    resetTimerRef.current = null;
    if (queueTimerRef.current) clearTimeout(queueTimerRef.current);
    queueTimerRef.current = null;
    queueRef.current = [];
    patternRef.current = setup.rawStart;
    movesRef.current = [];
    startRef.current = null;
    lockedRef.current = false;
    const player = playerRef.current;
    if (player) {
      player.experimentalSetupAlg = setup.setupAlg;
      player.alg = "";
      player.jumpToStart();
    }
    setTyped([]);
    setFlash("");
  }, [setup]);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const player = new TwistyPlayer({
      puzzle: "3x3x3", visualization: "3D", controlPanel: "none", background: "none",
      hintFacelets: "none", cameraLatitude: 28, cameraLongitude: 24, cameraDistance: 5, tempoScale: 3.6,
      experimentalSetupAlg: setup.setupAlg, experimentalSetupAnchor: "start", alg: "",
      experimentalStickeringMaskOrbits: buildHighlightMask(setup),
    });
    player.style.width = "100%";
    player.style.height = "100%";
    el.innerHTML = "";
    el.appendChild(player);
    playerRef.current = player;
    return () => {
      if (queueTimerRef.current) clearTimeout(queueTimerRef.current);
      if (resetTimerRef.current) clearTimeout(resetTimerRef.current);
      playerRef.current = null;
      player.remove();
    };
  }, [setup]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey || e.target instanceof HTMLInputElement ||
          e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return;
      if (e.code === "Escape") { e.preventDefault(); resetAttempt(); return; }
      if (lockedRef.current) return;
      if (e.code === "Backspace") {
        e.preventDefault();
        const last = movesRef.current.pop();
        if (!last) return;
        const undo = invertMove(last);
        patternRef.current = patternRef.current.applyMove(undo);
        queueRef.current.push(undo);
        if (!queueTimerRef.current) drain();
        if (movesRef.current.length === 0) startRef.current = null;
        setTyped([...movesRef.current]);
        return;
      }
      const move = getKeyMap()[e.code];
      if (!move) return;
      e.preventDefault();
      if (startRef.current === null) startRef.current = performance.now();
      patternRef.current = patternRef.current.applyMove(move);
      movesRef.current.push(move);
      queueRef.current.push(move);
      if (!queueTimerRef.current) drain();
      setTyped([...movesRef.current]);
      if (goalReached(patternRef.current, setup)) {
        lockedRef.current = true;
        const rep: Rep = { ms: Math.round(performance.now() - (startRef.current ?? performance.now())), htm: typedHtm(movesRef.current) };
        repsRef.current = [...repsRef.current, rep];
        setReps(repsRef.current);
        setFlash("ok");
        if (repsRef.current.length % REPS !== 0) resetTimerRef.current = setTimeout(resetAttempt, 1300);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [setup, drain, resetAttempt]);

  const batchDone = reps.length > 0 && reps.length % REPS === 0 && flash === "ok";
  const batch = batchDone ? reps.slice(-REPS) : [];
  const avgMs = batch.length ? batch.reduce((a, r) => a + r.ms, 0) / batch.length : 0;
  const avgHtm = batch.length ? batch.reduce((a, r) => a + r.htm, 0) / batch.length : 0;
  const bestMs = batch.length ? Math.min(...batch.map((r) => r.ms)) : 0;

  const { flat, ends } = expandForTyping(algorithm);
  let matchLen = 0;
  while (matchLen < typed.length && matchLen < flat.length && typed[matchLen] === flat[matchLen]) matchLen++;
  const deviated = typed.length > matchLen;
  const doneTokens = ends.filter((e) => e <= matchLen).length;
  const doneInBatch = reps.length % REPS;

  return (
    <div role="dialog" aria-modal="true" aria-label="F2L case practice" className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-sm">
      <div className="w-full max-w-xl space-y-3 rounded-2xl border border-zinc-800 bg-zinc-900 p-4 md:p-5">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h3 className="text-lg font-bold">Practice case · {title}</h3>
            <p className="mt-0.5 text-xs text-zinc-400">Solve with the keyboard (same keys as the home page) · target: {targetHtm} HTM · Backspace = undo · Esc = restart</p>
          </div>
          <button type="button" onClick={onClose} aria-label="Close" className="cursor-pointer rounded-lg bg-zinc-800 p-2 text-zinc-300 hover:bg-zinc-700"><X className="h-5 w-5" /></button>
        </div>

        <div className={`relative h-[280px] w-full rounded-xl border bg-zinc-950/60 ${flash === "ok" ? "border-emerald-500" : "border-zinc-800"}`}>
          <div ref={containerRef} className="h-full w-full" />
          {flash === "ok" && (
            <div className="pointer-events-none absolute inset-x-0 top-2 text-center text-sm font-semibold text-emerald-300">
              ✓ {secs(reps[reps.length - 1].ms)} · {reps[reps.length - 1].htm} moves
            </div>
          )}
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs text-zinc-400">
            <span>Recommended algorithm</span>
            <button type="button" onClick={() => setShowAlg((v) => !v)} className="cursor-pointer rounded border border-zinc-700 px-2 py-0.5 hover:bg-zinc-800">{showAlg ? "Hide (solve from memory)" : "Show"}</button>
          </div>
          {showAlg ? (
            <p className="flex flex-wrap gap-1.5 rounded-lg bg-zinc-950 p-3 font-mono text-sm">
              {algorithm.map((m, i) => (
                <span key={i} className={i < doneTokens ? "text-emerald-300" : i === doneTokens && !deviated ? "text-white underline underline-offset-4" : "text-zinc-400"}>{m}</span>
              ))}
            </p>
          ) : (
            <p className="rounded-lg bg-zinc-950 p-3 text-sm text-zinc-400">The algorithm is hidden. If you get stuck, press “Show”.</p>
          )}
          {deviated && <p className="text-[11px] text-amber-300">You are deviating from the algorithm; reaching the target still counts. Press Backspace to undo.</p>}
        </div>

        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-1.5" aria-label={`${doneInBatch} / ${REPS} reps`}>
            {Array.from({ length: REPS }, (_, i) => (
              <span key={i} className={`h-3 w-3 rounded-full ${i < (batchDone ? REPS : doneInBatch) ? "bg-emerald-400" : "bg-zinc-700"}`} />
            ))}
            <span className="ml-2 font-mono text-xs text-zinc-400">{batchDone ? REPS : doneInBatch}/{REPS}</span>
          </div>
          <button type="button" onClick={resetAttempt} className="cursor-pointer rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800">Start over</button>
        </div>

        {batchDone && (
          <div className="space-y-2 rounded-xl border border-emerald-800/60 bg-emerald-950/20 p-3">
            <p className="text-sm font-semibold text-emerald-300">{REPS} reps done!</p>
            <p className="font-mono text-xs text-zinc-200">Average {secs(avgMs)} · best {secs(bestMs)} · avg. {avgHtm.toFixed(1)} moves (target {targetHtm})</p>
            <div className="flex gap-2">
              <button type="button" onClick={resetAttempt} className="cursor-pointer rounded-lg bg-emerald-500 px-3 py-1.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400">{REPS} more reps</button>
              <button type="button" onClick={onClose} className="cursor-pointer rounded-lg border border-zinc-700 px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-800">Finish</button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
