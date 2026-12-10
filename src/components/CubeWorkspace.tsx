"use client";

import React, { useEffect, useRef, useState, useCallback } from "react";
import { TwistyPlayer } from "cubing/twisty";
import { startHintRefresh } from "@/lib/cubeAppearance";
import { adaptiveAnimation } from "@/lib/adaptiveCubeAnimation";
import { checkIsSolved, isRotationMove } from "@/lib/cubeHelpers";
import { getKeyMap } from "@/lib/hotkeys";
import { formatDuration } from "@/lib/formatTime";
import { analyzeCfopSolve, CFOP_ANALYSIS_VERSION } from "@/lib/cfopAnalyzer";
import type { MoveRecord, SolveRecord, SolvePenalty } from "@/types/solve";
import { RotateCcw, Keyboard, Eye, Layers, Gauge, SlidersHorizontal } from "lucide-react";
import Link from "next/link";
import { DEMO_HASH } from "@/lib/demoSolve";

interface CubeWorkspaceProps {
  onSolveComplete: (solve: SolveRecord) => void;
  newPersonalBest?: { id: string; ms: number } | null;
}

type CameraPreset = "front" | "angled" | "top";
type FeelPreset = "smooth" | "balanced" | "snappy";
type WorkspaceStatus = "ready" | "idle" | "inspecting" | "running" | "solved" | "dnf";

const CAMERA_PRESETS: Record<CameraPreset, { label: string; lon: number; lat: number }> = {
  front: { label: "Front", lon: 0, lat: 28 },
  angled: { label: "Slight Angle", lon: 22, lat: 25 },
  top: { label: "Top", lon: 0, lat: 38 },
};

const FEEL_PRESETS: Record<FeelPreset, { label: string; tempo: number; spacingMs: number }> = {
  smooth: { label: "Smooth", tempo: 2.2, spacingMs: 70 },
  balanced: { label: "Balanced", tempo: 2.8, spacingMs: 55 },
  snappy: { label: "Fast", tempo: 3.6, spacingMs: 40 },
};

function createScramble(length = 20): string {
  const faces = ["R", "L", "U", "D", "F", "B"];
  const modifiers = ["", "'", "2"];
  const axis: Record<string, number> = { R: 0, L: 0, U: 1, D: 1, F: 2, B: 2 };

  const moves: string[] = [];
  let lastFace = "";
  let secondLastFace = "";

  while (moves.length < length) {
    const face = faces[Math.floor(Math.random() * faces.length)];
    if (face === lastFace) continue;
    if (secondLastFace && axis[face] === axis[lastFace] && face === secondLastFace) {
      continue;
    }

    const mod = modifiers[Math.floor(Math.random() * modifiers.length)];
    moves.push(`${face}${mod}`);
    secondLastFace = lastFace;
    lastFace = face;
  }

  return moves.join(" ");
}

export default function CubeWorkspace({ onSolveComplete, newPersonalBest }: CubeWorkspaceProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const [showViewOptions, setShowViewOptions] = useState(false);
  const playerRef = useRef<TwistyPlayer | null>(null);
  const hintRefreshCleanupRef = useRef<(() => void) | null>(null);
  const hintsEnabledRef = useRef(true);

  const refreshHints = useCallback(() => {
    hintRefreshCleanupRef.current?.();
    hintRefreshCleanupRef.current = null;
    const player = playerRef.current;
    if (!player) return;
    hintRefreshCleanupRef.current = startHintRefresh(
      player,
      () => playerRef.current === player
    );
  }, []);

  const [scramble, setScramble] = useState<string>("");
  const [status, setStatus] = useState<WorkspaceStatus>("ready");
  const [elapsedMs, setElapsedMs] = useState<number>(0);
  const [inspectionElapsedMs, setInspectionElapsedMs] = useState<number>(0);
  const [moveCount, setMoveCount] = useState<number>(0);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("top");
  const [feelPreset, setFeelPreset] = useState<FeelPreset>("snappy");
  const [showHints, setShowHints] = useState<boolean>(true);

  const startTimeRef = useRef<number | null>(null);
  const inspectionStartRef = useRef<number | null>(null);
  const activePenaltyRef = useRef<SolvePenalty>("none");
  const [displayPenalty, setDisplayPenalty] = useState<SolvePenalty>("none");
  const lastMoveTimeRef = useRef<number | null>(null);
  const movesRef = useRef<MoveRecord[]>([]);
  const inspectionMovesRef = useRef<string[]>([]);
  const scrambleRef = useRef<string>("");
  const statusRef = useRef<WorkspaceStatus>("ready");
  const rafRef = useRef<number | null>(null);

  const visualQueueRef = useRef<string[]>([]);
  const isDrainingQueueRef = useRef<boolean>(false);
  const queueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feelPresetRef = useRef<FeelPreset>("snappy");

  const drainVisualQueue = useCallback(function drainVisualQueue() {
    if (visualQueueRef.current.length === 0) {
      isDrainingQueueRef.current = false;
      queueTimerRef.current = null;
      if (playerRef.current) playerRef.current.tempoScale = FEEL_PRESETS[feelPresetRef.current].tempo;
      return;
    }

    isDrainingQueueRef.current = true;
    const nextMove = visualQueueRef.current.shift()!;

    const preset = FEEL_PRESETS[feelPresetRef.current];
    const baseSpacing = isRotationMove(nextMove) ? Math.max(preset.spacingMs * 2, 110) : preset.spacingMs;
    const { tempo, spacingMs } = adaptiveAnimation(preset.tempo, baseSpacing, visualQueueRef.current.length);
    if (playerRef.current) {
      playerRef.current.tempoScale = tempo;
      playerRef.current.experimentalAddMove(nextMove);
    }
    queueTimerRef.current = setTimeout(drainVisualQueue, spacingMs);
  }, []);

  const enqueueVisualMove = useCallback(
    (move: string) => {
      visualQueueRef.current.push(move);
      if (!isDrainingQueueRef.current) {
        drainVisualQueue();
      }
    },
    [drainVisualQueue]
  );

  const applyCamera = useCallback((preset: CameraPreset) => {
    setCameraPreset(preset);
    if (playerRef.current) {
      playerRef.current.cameraLongitude = CAMERA_PRESETS[preset].lon;
      playerRef.current.cameraLatitude = CAMERA_PRESETS[preset].lat;
    }
  }, []);

  const applyFeel = useCallback((preset: FeelPreset) => {
    setFeelPreset(preset);
    feelPresetRef.current = preset;
    if (playerRef.current) {
      playerRef.current.tempoScale = FEEL_PRESETS[preset].tempo;
    }
  }, []);

  const toggleHints = useCallback(() => {
    const next = !hintsEnabledRef.current;
    hintsEnabledRef.current = next;
    setShowHints(next);
    if (playerRef.current) playerRef.current.hintFacelets = next ? "floating" : "none";
    refreshHints();
  }, [refreshHints]);

  const generateNewScramble = useCallback(() => {
    if (rafRef.current) cancelAnimationFrame(rafRef.current);
    if (queueTimerRef.current) clearTimeout(queueTimerRef.current);

    visualQueueRef.current = [];
    isDrainingQueueRef.current = false;
    queueTimerRef.current = null;
    if (playerRef.current) playerRef.current.tempoScale = FEEL_PRESETS[feelPresetRef.current].tempo;

    const scrStr = createScramble(20);

    scrambleRef.current = scrStr;
    movesRef.current = [];
    inspectionMovesRef.current = [];
    startTimeRef.current = null;
    inspectionStartRef.current = null;
    activePenaltyRef.current = "none";
    setDisplayPenalty("none");
    lastMoveTimeRef.current = null;
    statusRef.current = "idle";

    // On phones the cube and the timer must be on screen together, so bring the workspace into view.
    if (typeof window !== "undefined" && window.innerWidth < 768) {
      rootRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
    }

    setScramble(scrStr);
    setElapsedMs(0);
    setInspectionElapsedMs(0);
    setMoveCount(0);
    setStatus("idle");

    if (playerRef.current) {
      playerRef.current.experimentalSetupAlg = scrStr;
      playerRef.current.alg = "";
      refreshHints();
    }
  }, [refreshHints]);

  const abortSolveAsDnf = useCallback(
    (fromInspection = false) => {
      if (statusRef.current !== "running" && statusRef.current !== "inspecting") return;

      statusRef.current = "dnf";
      setStatus("dnf");
      if (rafRef.current) cancelAnimationFrame(rafRef.current);

      const now = performance.now();
      const finalDuration = fromInspection
        ? 0
        : Math.max(now - (startTimeRef.current ?? now), 1);
      setElapsedMs(finalDuration);

      const htmMoves = movesRef.current.filter((m) => !m.isRotation);
      const pauses = movesRef.current.slice(1).map((m) => m.deltaMs);
      const maxPauseMs = pauses.length > 0 ? Math.max(...pauses) : 0;
      const pauseCount = pauses.filter((p) => p >= 500).length;
      const htmCount = htmMoves.length;
      const tps =
        finalDuration > 0 ? Number((htmCount / (finalDuration / 1000)).toFixed(2)) : 0;

      const effectiveSetup = [scrambleRef.current, ...inspectionMovesRef.current]
        .filter(Boolean)
        .join(" ");

      onSolveComplete({
        id: crypto.randomUUID(),
        createdAt: Date.now(),
        scramble: effectiveSetup,
        durationMs: finalDuration,
        penalty: "DNF",
        moves: [...movesRef.current],
        htmCount,
        tps,
        maxPauseMs,
        pauseCount,
      });
    },
    [onSolveComplete]
  );

  // TwistyPlayer setup: standard 100% size + triggering a natural resize on Ctrl+Scroll zoom
  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const player = new TwistyPlayer({
      puzzle: "3x3x3",
      visualization: "3D",
      controlPanel: "none",
      background: "none",
      hintFacelets: "floating",
      cameraLongitude: CAMERA_PRESETS.top.lon,
      cameraLatitude: CAMERA_PRESETS.top.lat,
      cameraDistance: 4.5,
      tempoScale: FEEL_PRESETS.snappy.tempo,
      experimentalSetupAlg: "",
      alg: "",
    });

    player.style.width = "100%";
    player.style.height = "100%";
    container.innerHTML = "";
    container.appendChild(player);
    playerRef.current = player;

    // When the browser zooms with Ctrl+Scroll, visualViewport changes but sometimes the window resize event does not fire.
    // We trigger a natural window resize event so the Three.js renderer scales its canvas correctly.
    const handleViewportZoom = () => {
      window.dispatchEvent(new Event("resize"));
    };

    window.visualViewport?.addEventListener("resize", handleViewportZoom);

    refreshHints();

    return () => {
      hintRefreshCleanupRef.current?.();
      hintRefreshCleanupRef.current = null;
      if (playerRef.current === player) playerRef.current = null;
      window.visualViewport?.removeEventListener("resize", handleViewportZoom);
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (queueTimerRef.current) clearTimeout(queueTimerRef.current);
    };
  }, [refreshHints]);

  const updateTimer = useCallback(function updateTimer() {
    const now = performance.now();

    if (statusRef.current === "inspecting" && inspectionStartRef.current !== null) {
      const inspMs = now - inspectionStartRef.current;
      setInspectionElapsedMs(inspMs);

      if (inspMs >= 17000) {
        abortSolveAsDnf(true);
        return;
      }

      rafRef.current = requestAnimationFrame(updateTimer);
      return;
    }

    if (statusRef.current === "running" && startTimeRef.current !== null) {
      setElapsedMs(now - startTimeRef.current);
      rafRef.current = requestAnimationFrame(updateTimer);
    }
  }, [abortSolveAsDnf]);

  useEffect(() => {
    const handleKeyDown = async (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        e.repeat
      ) {
        return;
      }

      if (e.code === "Escape") {
        e.preventDefault();
        if (statusRef.current === "running" || statusRef.current === "inspecting") {
          abortSolveAsDnf(statusRef.current === "inspecting");
        } else {
          generateNewScramble();
        }
        return;
      }

      if (e.code === "Space") {
        e.preventDefault();
        generateNewScramble();
        return;
      }

      if (statusRef.current === "ready") return;

      const move = getKeyMap()[e.code];
      if (!move || statusRef.current === "solved" || statusRef.current === "dnf") return;

      e.preventDefault();
      const now = performance.now();

      if (statusRef.current === "idle" && isRotationMove(move)) {
        statusRef.current = "inspecting";
        setStatus("inspecting");
        inspectionStartRef.current = now;
        setInspectionElapsedMs(0);
        inspectionMovesRef.current.push(move);
        enqueueVisualMove(move);
        rafRef.current = requestAnimationFrame(updateTimer);
        return;
      }

      if (statusRef.current === "inspecting" && isRotationMove(move)) {
        inspectionMovesRef.current.push(move);
        enqueueVisualMove(move);
        return;
      }

      if (statusRef.current === "idle" || statusRef.current === "inspecting") {
        if (statusRef.current === "inspecting" && inspectionStartRef.current !== null) {
          const inspDuration = now - inspectionStartRef.current;
          if (inspDuration >= 15000 && inspDuration < 17000) {
            activePenaltyRef.current = "+2";
            setDisplayPenalty("+2");
          } else if (inspDuration >= 17000) {
            abortSolveAsDnf(true);
            return;
          }
        }

        statusRef.current = "running";
        setStatus("running");
        startTimeRef.current = now;
        lastMoveTimeRef.current = now;
        if (rafRef.current) cancelAnimationFrame(rafRef.current);
        rafRef.current = requestAnimationFrame(updateTimer);
      }

      const timestampMs = now - (startTimeRef.current ?? now);
      const deltaMs = lastMoveTimeRef.current ? now - lastMoveTimeRef.current : 0;
      lastMoveTimeRef.current = now;

      const record: MoveRecord = {
        index: movesRef.current.length,
        move,
        timestampMs,
        deltaMs,
        isRotation: isRotationMove(move),
      };

      movesRef.current.push(record);
      const htmMoves = movesRef.current.filter((m) => !m.isRotation);
      setMoveCount(htmMoves.length);

      enqueueVisualMove(move);

      const effectiveSetup = [scrambleRef.current, ...inspectionMovesRef.current]
        .filter(Boolean)
        .join(" ");
      const moveStrings = movesRef.current.map((m) => m.move);
      const solved = await checkIsSolved(effectiveSetup, moveStrings);

      if (solved) {
        statusRef.current = "solved";
        setStatus("solved");
        if (rafRef.current) cancelAnimationFrame(rafRef.current);

        const finalDuration = Math.max(timestampMs, 1);
        setElapsedMs(finalDuration);

        const pauses = movesRef.current.slice(1).map((m) => m.deltaMs);
        const maxPauseMs = pauses.length > 0 ? Math.max(...pauses) : 0;
        const pauseCount = pauses.filter((p) => p >= 500).length;
        const htmCount = htmMoves.length;
        const tps = Number((htmCount / (finalDuration / 1000)).toFixed(2));

        const recordedMoves = [...movesRef.current];
        const cfop = await analyzeCfopSolve(effectiveSetup, recordedMoves, finalDuration);

        onSolveComplete({
          id: crypto.randomUUID(),
          createdAt: Date.now(),
          scramble: effectiveSetup,
          durationMs: finalDuration,
          penalty: activePenaltyRef.current,
          moves: recordedMoves,
          htmCount,
          tps,
          maxPauseMs,
          pauseCount,
          cfop,
          cfopVersion: CFOP_ANALYSIS_VERSION,
        });
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [abortSolveAsDnf, enqueueVisualMove, generateNewScramble, onSolveComplete, updateTimer]);

  // Truncated, not rounded: a running timer must never show time that has not elapsed yet.
  const formatTime = (ms: number) => formatDuration(ms, 2, true);

  const remainingInspectionSec = Math.max(0, 15 - inspectionElapsedMs / 1000);
  const isInspectionOver15 = inspectionElapsedMs >= 15000;
  const isInspection12Warn = inspectionElapsedMs >= 12000 && inspectionElapsedMs < 15000;
  const isInspection8Warn = inspectionElapsedMs >= 8000 && inspectionElapsedMs < 12000;
  const showPersonalBest = status === "solved" && newPersonalBest != null && newPersonalBest.ms === elapsedMs + (displayPenalty === "+2" ? 2000 : 0);

  return (
    <div ref={rootRef} className="flex scroll-mt-24 flex-col items-center justify-between bg-zinc-900/80 border border-zinc-800 rounded-2xl p-3 sm:p-6 shadow-xl">
      {status === "ready" && (
        <p className="mb-3 w-full px-1 text-center text-sm text-zinc-400">
          CubeLab times your solve and breaks it into Cross, F2L, OLL and PLL to show where you lose time.{" "}
          <Link href={`/share#${DEMO_HASH}`} className="text-emerald-400 underline underline-offset-2 hover:text-emerald-300">See a sample analysis →</Link>
        </p>
      )}
      {/* Top bar: Scramble + Controls */}
      <div className="w-full flex flex-col gap-3 bg-zinc-950/90 border border-zinc-800/80 rounded-xl px-4 py-3">
        <div className="flex items-center justify-between gap-4">
          <p className="font-mono text-sm md:text-base text-zinc-200 tracking-wide text-center flex-1">
            {status === "ready"
              ? <><span className="hidden md:inline">Press SPACE to start and get the first scramble</span><span className="md:hidden">Tap ↻ to get the first scramble, then use the keypad below</span></>
              : scramble}
          </p>
          <button
            onClick={() => setShowViewOptions((v) => !v)}
            title="View options"
            aria-expanded={showViewOptions}
            className="md:hidden p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition cursor-pointer shrink-0"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
          <button
            onClick={generateNewScramble}
            title="New Scramble (Space)"
            className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 transition cursor-pointer shrink-0"
          >
            <RotateCcw className="w-4 h-4" />
          </button>
        </div>

        {/* Bottom control strip */}
        <div className={`${showViewOptions ? "flex" : "hidden"} md:flex flex-wrap items-center justify-center gap-2 pt-2 border-t border-zinc-900`}>
          <button
            onClick={toggleHints}
            title="Toggle back/side face color hints"
            className={`flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-xs transition cursor-pointer ${
              showHints
                ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                : "bg-zinc-900 border-zinc-800 text-zinc-400 hover:text-zinc-200"
            }`}
          >
            <Layers className="w-3.5 h-3.5" />
            <span>Back Faces: {showHints ? "On" : "Off"}</span>
          </button>

          <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded-lg p-0.5 text-xs">
            <Gauge className="w-3.5 h-3.5 text-zinc-400 mx-1.5" />
            {(Object.keys(FEEL_PRESETS) as FeelPreset[]).map((key) => (
              <button
                key={key}
                onClick={() => applyFeel(key)}
                className={`px-2 py-0.5 rounded-md transition cursor-pointer ${
                  feelPreset === key
                    ? "bg-zinc-700 text-white font-medium"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {FEEL_PRESETS[key].label}
              </button>
            ))}
          </div>

          <div className="flex items-center bg-zinc-900 border border-zinc-800 rounded-lg p-0.5 text-xs">
            <Eye className="w-3.5 h-3.5 text-zinc-400 mx-1.5" />
            {(Object.keys(CAMERA_PRESETS) as CameraPreset[]).map((key) => (
              <button
                key={key}
                onClick={() => applyCamera(key)}
                className={`px-2 py-0.5 rounded-md transition cursor-pointer ${
                  cameraPreset === key
                    ? "bg-zinc-700 text-white font-medium"
                    : "text-zinc-400 hover:text-zinc-200"
                }`}
              >
                {CAMERA_PRESETS[key].label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* Middle area: 3D cube */}
      <div className="relative w-full h-[340px] sm:h-[420px] md:h-[500px] my-3 flex items-center justify-center">
        <div ref={containerRef} className="w-full h-full" />
      </div>

      {/* Bottom bar: Timer / Inspection and live metrics */}
      <div className="w-full grid grid-cols-2 md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 border-t border-zinc-800 pt-4">
        <div className="order-2 md:order-1 hidden md:flex min-w-0 items-center gap-2 text-xs text-zinc-400">
          <Keyboard className="w-4 h-4 text-emerald-400" />
          <span>
            {status === "ready"
              ? "Space: Scramble • Rotation: 15s Inspection"
              : "Rotation: 15s Inspection • ESC: DNF • Space: New"}
          </span>
        </div>

        {/* Center counter */}
        <div className="relative order-1 col-span-2 md:order-2 md:col-span-1 flex flex-col items-center justify-self-center">
          {showPersonalBest && (
            <span key={newPersonalBest?.id} role="status" className="absolute -top-4 whitespace-nowrap text-[10px] font-bold tracking-widest text-emerald-300 motion-safe:animate-pulse">★ NEW PB</span>
          )}
          {status === "inspecting" ? (
            <>
              <div
                className={`font-mono text-4xl md:text-5xl font-bold tracking-tight ${
                  isInspectionOver15
                    ? "text-red-500"
                    : isInspection12Warn
                    ? "text-orange-400"
                    : isInspection8Warn
                    ? "text-amber-300"
                    : "text-sky-400"
                }`}
              >
                {isInspectionOver15 ? "+2" : `${remainingInspectionSec.toFixed(1)}s`}
              </div>
              <span className="text-[11px] font-mono text-zinc-400 mt-0.5">
                {isInspectionOver15
                  ? "15s Exceeded (+2 Penalty • 17s DNF)"
                  : isInspection12Warn
                  ? "12s Warning!"
                  : isInspection8Warn
                  ? "8s Warning"
                  : "Inspection Time"}
              </span>
            </>
          ) : (
            <div
              className={`font-mono text-4xl md:text-5xl font-bold tracking-tight ${showPersonalBest ? "motion-safe:animate-pulse drop-shadow-[0_0_14px_rgba(52,211,153,0.65)]" : ""} ${
                status === "dnf"
                  ? "text-red-500"
                  : status === "solved"
                  ? displayPenalty === "+2"
                    ? "text-amber-400"
                    : "text-emerald-400"
                  : status === "running"
                  ? displayPenalty === "+2"
                    ? "text-amber-300"
                    : "text-amber-400"
                  : "text-zinc-100"
              }`}
            >
              {status === "dnf"
                ? "DNF"
                : status === "solved" && displayPenalty === "+2"
                ? `${formatTime(elapsedMs + 2000)}+`
                : formatTime(elapsedMs)}
            </div>
          )}
        </div>

        <div className="order-3 min-w-0 text-right font-mono text-sm text-zinc-400">
          <div>{moveCount} HTM</div>
          <div className="text-xs text-zinc-400">
            {elapsedMs > 0 ? ((moveCount / (elapsedMs / 1000)) || 0).toFixed(1) : "0.0"} TPS
          </div>
        </div>
      </div>
    </div>
  );
}
