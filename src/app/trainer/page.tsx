"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { TwistyPlayer } from "cubing/twisty";
import { startHintRefresh } from "@/lib/cubeAppearance";
import { adaptiveAnimation } from "@/lib/adaptiveCubeAnimation";
import { selectRecentAnalyzedSolves } from "@/lib/solveHistory";
import { isRotationMove } from "@/lib/cubeHelpers";
import { getKeyMap } from "@/lib/hotkeys";
import {
  getTrainerPuzzle,
  loadTrainerCases,
  readTrainerAttempts,
  saveTrainerAttempt,
  trainerGoalMet,
  TRAINER_CROSS_OPTIONS,
  trainerDisplaySetup,
  type TrainerCrossColor,
  type TrainerAttempt,
  type TrainerCase,
  type TrainerMode,
} from "@/lib/ollPllTrainer";
import type { KPattern } from "cubing/kpuzzle";
import { pickSmartTrainingCase } from "@/lib/smartTrainingEngine";
import type { CfopStageMetric, SolveRecord } from "@/types/solve";
import { formatDuration } from "@/lib/formatTime";

type CameraPreset = "front" | "angled" | "top";
const CAMERA_PRESETS: Record<CameraPreset, { label: string; lon: number; lat: number }> = {
  front: { label: "Front", lon: 0, lat: 28 },
  angled: { label: "Slight Angle", lon: 22, lat: 25 },
  top: { label: "Top", lon: 0, lat: 38 },
};
const UI_STORAGE_KEY = "rubiks_ai_coach_trainer_ui_v2";
const SOLVE_STORAGE_KEY = "rubiks_ai_coach_solves_v1";

function mean(nums: number[]): number | null {
  return nums.length ? nums.reduce((sum, n) => sum + n, 0) / nums.length : null;
}

// Normal solve data is read-only. This is not an algorithm-case recognizer.
function stageReport(solves: SolveRecord[], mode: "OLL" | "PLL") {
  const valid: { metric: CfopStageMetric; firstMoveGap: number | null }[] = [];
  for (const solve of solves) {
    if (solve.penalty === "DNF") continue;
    const stage = mode === "OLL" ? solve.cfop?.oll : solve.cfop?.pll;
    if (!stage || stage.htmCount < 1 || stage.durationMs <= 0) continue;
    const first = solve.moves.find((m) => !m.isRotation && m.timestampMs > stage.startMs + 0.001 && m.timestampMs <= stage.endMs + 0.001);
    valid.push({ metric: stage, firstMoveGap: first ? Math.max(0, first.timestampMs - stage.startMs) : null });
  }
  return {
    count: valid.length,
    avgDurationMs: mean(valid.map((v) => v.metric.durationMs)),
    avgHtm: mean(valid.map((v) => v.metric.htmCount)),
    avgFirstMoveGapMs: mean(valid.map((v) => v.firstMoveGap).filter((v): v is number => v !== null)),
  };
}


function fmtTime(ms: number) { return formatDuration(ms); }

export default function OllPllTrainerPage() {
  const cubeRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<TwistyPlayer | null>(null);
  const appearanceCleanupRef = useRef<(() => void) | null>(null);
  const refreshAppearance = useCallback((player: TwistyPlayer) => {
    appearanceCleanupRef.current?.();
    appearanceCleanupRef.current = startHintRefresh(player, () => playerRef.current === player);
  }, []);
  const stateRef = useRef<KPattern | null>(null);
  const activeCaseRef = useRef<TrainerCase | null>(null);
  const phaseRef = useRef<"ready" | "running" | "done">("ready");
  const startedAtRef = useRef<number | null>(null);
  const completedMovesRef = useRef(0);
  const queueRef = useRef<string[]>([]);
  const queueTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const nextTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const isDrainingRef = useRef(false);
  const casesRef = useRef<TrainerCase[]>([]);
  const settingsRef = useRef({ mode: "PLL" as TrainerMode, caseId: "smart", autoNext: true, crossColor: "white" as TrainerCrossColor });
  const epochRef = useRef(0);
  const recentSmartCasesRef = useRef<string[]>([]);
  const attemptsRef = useRef<TrainerAttempt[]>([]);

  const [cases, setCases] = useState<TrainerCase[]>([]);
  const [mode, setMode] = useState<TrainerMode>("PLL");
  const [caseId, setCaseId] = useState("smart");
  const [smartReason, setSmartReason] = useState<string | null>(null);
  const [active, setActive] = useState<TrainerCase | null>(null);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showAlgorithm, setShowAlgorithm] = useState(false);
  const [autoNext, setAutoNext] = useState(true);
  const [cameraPreset, setCameraPreset] = useState<CameraPreset>("top");
  const [crossColor, setCrossColor] = useState<TrainerCrossColor>("white");
  const [normalSolves, setNormalSolves] = useState<SolveRecord[]>([]);
  const [phase, setPhase] = useState<"ready" | "running" | "done">("ready");
  const [elapsed, setElapsed] = useState(0);
  const [htm, setHtm] = useState(0);
  const [attempts, setAttempts] = useState<TrainerAttempt[]>([]);

  const stopQueue = useCallback(() => {
    if (queueTimerRef.current) clearTimeout(queueTimerRef.current);
    queueRef.current = [];
    isDrainingRef.current = false;
    queueTimerRef.current = null;
    if (playerRef.current) playerRef.current.tempoScale = 3.4;
  }, []);

  const drain = useCallback(function drainNext() {
    const next = queueRef.current.shift();
    if (!next) {
      isDrainingRef.current = false;
      queueTimerRef.current = null;
      if (playerRef.current) playerRef.current.tempoScale = 3.4;
      return;
    }
    isDrainingRef.current = true;
    const { tempo, spacingMs } = adaptiveAnimation(3.4, isRotationMove(next) ? 105 : 48, queueRef.current.length);
    if (playerRef.current) {
      playerRef.current.tempoScale = tempo;
      playerRef.current.experimentalAddMove(next);
    }
    queueTimerRef.current = setTimeout(drainNext, spacingMs);
  }, []);

  const queueMove = useCallback((move: string) => {
    queueRef.current.push(move);
    if (!isDrainingRef.current) drain();
  }, [drain]);

  const loadCase = useCallback(async (requested?: TrainerCase) => {
    if (nextTimerRef.current) clearTimeout(nextTimerRef.current);
    const epoch = ++epochRef.current;
    const { mode: selectedMode, caseId: selectedId, crossColor: selectedCross } = settingsRef.current;
    const choices = casesRef.current.filter((item) => item.mode === selectedMode &&
      (selectedId === "random" || selectedId === "smart" || selectedId === item.id));
    if (choices.length === 0) { setError("There is no verified case for this practice."); return; }
    const smartPick = selectedId === "smart" && !requested
      ? pickSmartTrainingCase(choices, attemptsRef.current, {
          crossColor: selectedCross,
          recentCaseIds: recentSmartCasesRef.current,
        })
      : null;
    const available = requested && choices.some((c) => c.id === requested.id)
      ? requested : smartPick?.selected ?? choices[Math.floor(Math.random() * choices.length)];
    try {
      const puzzle = await getTrainerPuzzle();
      if (epoch !== epochRef.current) return;
      const { Alg } = await import("cubing/alg");
      if (epoch !== epochRef.current) return;
      const pattern = puzzle.defaultPattern().applyAlg(Alg.fromString(available.setup));
      // The rotated display setup must also be solvable with the selected Cross color.
      // The check is programmatic only; the canonical state is kept for solve detection.
      const visualPattern = puzzle.defaultPattern().applyAlg(
        Alg.fromString(trainerDisplaySetup(available, selectedCross))
      );
      const verifiedEnd = visualPattern.applyAlg(Alg.fromString(available.algorithm));
      if (!verifiedEnd.experimentalIsSolved({ ignorePuzzleOrientation: true, ignoreCenterOrientation: true })) {
        throw new Error("The case could not be verified for the selected Cross color.");
      }
      if (epoch !== epochRef.current) return;
      stopQueue();
      stateRef.current = pattern;
      activeCaseRef.current = available;
      phaseRef.current = "ready";
      startedAtRef.current = null;
      completedMovesRef.current = 0;
      setPhase("ready");
      setElapsed(0);
      setHtm(0);
      setActive(available);
      setSmartReason(smartPick?.insight.reason ?? null);
      recentSmartCasesRef.current = [available.id, ...recentSmartCasesRef.current.filter((id) => id !== available.id)].slice(0, 5);
      setError(null);
      const p = playerRef.current;
      if (p) {
        // A global orientation is added only to the visual setup. The mathematical state
        // stays canonical and the old, verified OLL/PLL finish check is used.
        p.experimentalSetupAlg = trainerDisplaySetup(available, selectedCross);
        p.alg = "";
        refreshAppearance(p);
      }
    } catch (e) {
      setError(`The case could not be prepared: ${e instanceof Error ? e.message : "Unknown error"}`);
    }
  }, [stopQueue, refreshAppearance]);

  const loadCaseRef = useRef(loadCase);
  useEffect(() => { loadCaseRef.current = loadCase; }, [loadCase]);

  useEffect(() => {
    settingsRef.current = { mode, caseId, autoNext, crossColor };
  }, [mode, caseId, autoNext, crossColor]);

  useEffect(() => {
    if (!cubeRef.current) return;
    const player = new TwistyPlayer({
      puzzle: "3x3x3", visualization: "3D", controlPanel: "none",
      background: "none", hintFacelets: "floating", cameraLatitude: CAMERA_PRESETS.top.lat,
      cameraLongitude: CAMERA_PRESETS.top.lon, cameraDistance: 4.5, tempoScale: 3.4,
      experimentalSetupAlg: "", alg: "",
    });
    player.style.width = "100%";
    player.style.height = "100%";
    cubeRef.current.replaceChildren(player);
    playerRef.current = player;
    refreshAppearance(player);
    const storedAttempts = readTrainerAttempts();
    attemptsRef.current = storedAttempts;
    setAttempts(storedAttempts);
    try {
      const rawPrefs = JSON.parse(localStorage.getItem(UI_STORAGE_KEY) || "null") as
        { camera?: CameraPreset; cross?: TrainerCrossColor } | null;
      if (rawPrefs && rawPrefs.camera && rawPrefs.camera in CAMERA_PRESETS) {
        setCameraPreset(rawPrefs.camera);
        player.cameraLongitude = CAMERA_PRESETS[rawPrefs.camera].lon;
        player.cameraLatitude = CAMERA_PRESETS[rawPrefs.camera].lat;
      }
      if (rawPrefs?.cross && TRAINER_CROSS_OPTIONS.some((c) => c.color === rawPrefs.cross)) {
        setCrossColor(rawPrefs.cross);
        settingsRef.current.crossColor = rawPrefs.cross;
      }
    } catch { /* If preferences cannot be read, defaults are used. */ }
    try {
      const rawSolves: unknown = JSON.parse(localStorage.getItem(SOLVE_STORAGE_KEY) || "[]");
      if (Array.isArray(rawSolves)) {
        setNormalSolves(selectRecentAnalyzedSolves(rawSolves, 100));
      }
    } catch { /* Never write to the normal solve record. */ }
    let mounted = true;
    loadTrainerCases().then((items) => {
      if (!mounted) return;
      casesRef.current = items;
      setCases(items);
      setReady(true);
      if (!items.some((item) => item.mode === "PLL")) setError("The PLL algorithms could not be verified.");
      else void loadCaseRef.current();
    }).catch((e) => {
      if (mounted) setError(`The Trainer could not be started: ${e instanceof Error ? e.message : "Unknown error"}`);
    });
    return () => {
      mounted = false;
      // epochRef is not a DOM node but an invalidation counter: incrementing the current value on cleanup is intentional.
      // eslint-disable-next-line react-hooks/exhaustive-deps
      ++epochRef.current;
      stopQueue();
      if (nextTimerRef.current) clearTimeout(nextTimerRef.current);
      appearanceCleanupRef.current?.();
      appearanceCleanupRef.current = null;
      playerRef.current = null;
      player.remove();
    };
  }, [stopQueue, refreshAppearance]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.repeat || e.altKey || e.ctrlKey || e.metaKey ||
          e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement ||
          e.target instanceof HTMLSelectElement || (e.target instanceof HTMLElement && e.target.isContentEditable)) return;

      if (e.code === "Space") { e.preventDefault(); void loadCaseRef.current(); return; }
      if (e.code === "Escape") {
        e.preventDefault();
        void loadCaseRef.current(activeCaseRef.current ?? undefined);
        return;
      }
      const move = getKeyMap()[e.code];
      if (!move || !stateRef.current || !activeCaseRef.current || phaseRef.current === "done") return;
      e.preventDefault();
      const now = performance.now();
      if (phaseRef.current === "ready") {
        phaseRef.current = "running";
        startedAtRef.current = now;
        setPhase("running");
      }
      try {
        // Even if the animation lags behind, the mathematical move order follows what the keyboard really did.
        const nextState = stateRef.current.applyMove(move);
        stateRef.current = nextState;
        if (!isRotationMove(move)) {
          completedMovesRef.current += 1;
          setHtm(completedMovesRef.current);
        }
        queueMove(move);
        const time = Math.max(1, now - (startedAtRef.current ?? now));
        setElapsed(time);
        if (trainerGoalMet(nextState, activeCaseRef.current.mode)) {
          phaseRef.current = "done";
          setPhase("done");
          setElapsed(time);
          const attempt: TrainerAttempt = {
            id: crypto.randomUUID(), caseId: activeCaseRef.current.id, crossColor: settingsRef.current.crossColor,
            mode: activeCaseRef.current.mode, createdAt: Date.now(),
            durationMs: time, htm: completedMovesRef.current,
          };
          const updated = saveTrainerAttempt(attempt);
          attemptsRef.current = updated;
          setAttempts(updated);
          if (settingsRef.current.autoNext) {
            nextTimerRef.current = setTimeout(() => { void loadCaseRef.current(); }, 1400);
          }
        }
      } catch (err) {
        setError(`The move could not be processed (${move}): ${err instanceof Error ? err.message : "Unknown error"}`);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [queueMove]);

  useEffect(() => {
    if (phase !== "running") return;
    let raf = 0;
    const tick = () => {
      if (startedAtRef.current !== null) setElapsed(performance.now() - startedAtRef.current);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [phase]);

  const modeCases = useMemo(() => cases.filter((item) => item.mode === mode), [cases, mode]);
  const history = useMemo(() => attempts.filter((item) => item.mode === mode), [attempts, mode]);
  const currentHistory = useMemo(() => attempts.filter((item) => item.caseId === active?.id), [attempts, active?.id]);
  const personalBest = currentHistory.length ? Math.min(...currentHistory.map((x) => x.durationMs)) : null;
  const allTimeAvg = mean(currentHistory.map((x) => x.durationMs));
  const currentColorHistory = currentHistory.filter((x) => x.crossColor === crossColor);
  const currentColorAvg = mean(currentColorHistory.map((x) => x.durationMs));
  const perAlgorithm = useMemo(() => modeCases.map((item) => {
    const hist = attempts.filter((a) => a.caseId === item.id);
    return {
      item, count: hist.length, avgMs: mean(hist.map((a) => a.durationMs)),
      bestMs: hist.length ? Math.min(...hist.map((a) => a.durationMs)) : null,
      last5Ms: mean(hist.slice(-5).map((a) => a.durationMs)),
    };
  }), [attempts, modeCases]);
  const normalOll = useMemo(() => stageReport(normalSolves, "OLL"), [normalSolves]);
  const normalPll = useMemo(() => stageReport(normalSolves, "PLL"), [normalSolves]);

  const applyCamera = (preset: CameraPreset) => {
    setCameraPreset(preset);
    const player = playerRef.current;
    if (player) {
      player.cameraLongitude = CAMERA_PRESETS[preset].lon;
      player.cameraLatitude = CAMERA_PRESETS[preset].lat;
    }
    try { localStorage.setItem(UI_STORAGE_KEY, JSON.stringify({ camera: preset, cross: settingsRef.current.crossColor })); } catch {}
  };
  const applyCross = (color: TrainerCrossColor) => {
    setCrossColor(color);
    settingsRef.current.crossColor = color;
    try { localStorage.setItem(UI_STORAGE_KEY, JSON.stringify({ camera: cameraPreset, cross: color })); } catch {}
    void loadCaseRef.current(activeCaseRef.current ?? undefined);
  };
  const lastFiveAvg = currentHistory.length
    ? currentHistory.slice(-5).reduce((sum, item) => sum + item.durationMs, 0) / Math.min(currentHistory.length, 5)
    : null;

  return (
    <main className="min-h-[calc(100dvh-3.5rem)] bg-zinc-950 text-zinc-100 px-4 py-4 md:px-6">
      <div className="max-w-[1460px] mx-auto space-y-3">
        <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 px-1">
          <h1 className="text-base font-semibold tracking-tight text-zinc-100">OLL / PLL Trainer</h1>
          <p className="text-xs text-zinc-400">{modeCases.length} {mode} cases · Solve with the keyboard</p>
        </header>

        {error && <div role="alert" className="rounded-lg border border-red-800 bg-red-950/30 p-3 text-red-200 text-sm">{error}</div>}

        <div className="grid gap-4 items-start lg:grid-cols-[minmax(0,1.3fr)_minmax(290px,0.7fr)] xl:grid-cols-[minmax(235px,0.76fr)_minmax(0,1.8fr)_minmax(285px,1fr)]">
          <section className="order-3 lg:col-span-2 xl:order-1 xl:col-span-1 min-w-0 border border-zinc-800 rounded-2xl bg-zinc-900/75 p-3 space-y-2">
            <h2 className="text-sm font-semibold">{mode} · Case averages</h2>
            <p className="text-[11px] leading-4 text-zinc-400">You can click a case name to practice it. Averages cover all Cross colors.</p>
            <div className="max-h-[540px] overflow-y-auto overflow-x-hidden pr-1 [scrollbar-width:thin] [scrollbar-color:#3f3f46_#18181b] [color-scheme:dark]">
              <table className="w-full table-fixed text-xs text-left">
                <colgroup><col className="w-[43%]" /><col className="w-[11%]" /><col className="w-[24%]" /><col className="w-[22%]" /></colgroup>
                <thead className="sticky top-0 z-10 bg-zinc-900 text-[11px] text-zinc-400 border-b border-zinc-700">
                  <tr>
                    <th className="py-2 pr-1">Case</th>
                    <th className="py-2 text-right">n</th>
                    <th className="py-2 text-right">Avg.</th>
                    <th className="py-2 text-right">PB</th>
                  </tr>
                </thead>
                <tbody>
                  {perAlgorithm.map(({ item, count, avgMs, bestMs, last5Ms }) => (
                    <tr key={item.id} className={`border-b border-zinc-800/60 hover:bg-zinc-800/50 ${active?.id === item.id ? "bg-emerald-500/10" : ""}`}>
                      <td className="py-2 pr-1 align-top leading-4">
                        <button type="button" onClick={() => { setCaseId(item.id); settingsRef.current.caseId = item.id; void loadCaseRef.current(item); }}
                          className="cursor-pointer text-left text-emerald-300 hover:underline break-words">{item.name}</button>
                        <div title="Average of last 5" className="text-[10px] font-mono text-zinc-400 mt-0.5">
                          Last 5: {last5Ms !== null ? fmtTime(last5Ms) : "—"}
                        </div>
                      </td>
                      <td className="py-2 font-mono text-right align-top tabular-nums">{count}</td>
                      <td className="py-2 font-mono text-right align-top tabular-nums whitespace-nowrap">{avgMs !== null ? fmtTime(avgMs) : "—"}</td>
                      <td className="py-2 font-mono text-right align-top tabular-nums whitespace-nowrap">{bestMs !== null ? fmtTime(bestMs) : "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className="order-1 xl:order-2 min-w-0 border border-zinc-800 rounded-2xl bg-zinc-900/75 p-3 md:p-4 space-y-2.5">
            <div className="grid sm:grid-cols-2 items-end gap-2">
              <div className="flex p-0.5 bg-zinc-950 rounded-lg border border-zinc-800">
                {(["OLL", "PLL"] as TrainerMode[]).map((m) => (
                  <button type="button" key={m} onClick={() => {
                    setMode(m); setCaseId("smart");
                    settingsRef.current = { ...settingsRef.current, mode: m, caseId: "smart" };
                    void loadCaseRef.current();
                  }} className={`flex-1 rounded-md px-2 py-1.5 text-sm font-bold cursor-pointer ${mode === m ? "bg-emerald-600 text-black" : "text-zinc-400 hover:text-white"}`}>{m}</button>
                ))}
              </div>
              <label className="text-xs text-zinc-400 flex flex-col gap-1">
                Case selection
                <select value={caseId} onChange={(e) => {
                  const v = e.target.value;
                  setCaseId(v); settingsRef.current = { ...settingsRef.current, caseId: v };
                  void loadCaseRef.current();
                }} className="bg-zinc-950 border border-zinc-700 rounded-lg text-zinc-100 px-2 py-1.5 text-sm min-w-0 w-full">
                  <option value="smart">Smart training ({modeCases.length} cases)</option>
                  <option value="random">Random ({modeCases.length} cases)</option>
                  {modeCases.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select>
              </label>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-x-3 gap-y-2 px-2.5 py-2 rounded-xl border border-zinc-800 bg-zinc-950/40">
              <div className="space-y-1">
                <div className="text-xs text-zinc-400">Cube angle</div>
                <div className="flex p-0.5 gap-1 bg-zinc-950 rounded-lg border border-zinc-800">
                  {(Object.keys(CAMERA_PRESETS) as CameraPreset[]).map((name) => (
                    <button type="button" key={name} onClick={() => applyCamera(name)}
                      className={`cursor-pointer px-2.5 py-1 text-xs rounded-md ${cameraPreset === name ? "bg-zinc-700 text-white" : "text-zinc-400 hover:text-white"}`}>
                      {CAMERA_PRESETS[name].label}
                    </button>
                  ))}
                </div>
              </div>
              <label className="flex flex-col gap-1 text-xs text-zinc-400">
                Face with the Cross on the bottom
                <select value={crossColor} onChange={(e) => applyCross(e.target.value as TrainerCrossColor)}
                  className="rounded-lg bg-zinc-950 text-zinc-100 border border-zinc-700 px-2 py-1.5 text-sm cursor-pointer">
                  {TRAINER_CROSS_OPTIONS.map((c) => (
                    <option key={c.color} value={c.color}>{c.label} Cross · Top {c.llLabel}</option>
                  ))}
                </select>
              </label>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <div className="text-lg font-semibold leading-tight">{active ? `${active.mode} · ${active.name}` : ready ? "No case selected" : "Verifying cases..."}</div>
                <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] text-zinc-400 mt-0.5">
                  {active?.note && <span>{active.note}</span>}
                  {caseId === "smart" && smartReason && (
                    <span className="text-emerald-300/80">Smart pick: {smartReason}</span>
                  )}
                </div>
              </div>
              <div className="text-right shrink-0">
                <div className="font-mono text-3xl font-bold text-emerald-400">{fmtTime(elapsed)}</div>
                <div className="text-xs text-zinc-400">{htm} HTM · {phase === "done" ? "Completed" : phase === "running" ? "Solving" : "Ready"}</div>
              </div>
            </div>

            <div className="h-[320px] md:h-[clamp(280px,calc(100dvh_-_365px),465px)] w-full rounded-xl bg-zinc-950/30 overflow-hidden">
              <div ref={cubeRef} className="w-full h-full" />
            </div>
            <div className="flex flex-wrap gap-2 items-center">
              <button type="button" onClick={() => void loadCaseRef.current()} disabled={!ready} className="cursor-pointer rounded-lg bg-emerald-500 hover:bg-emerald-400 disabled:opacity-40 text-zinc-950 font-semibold px-3 py-1.5 text-sm">New case (Space)</button>
              <button type="button" onClick={() => void loadCaseRef.current(active ?? undefined)} disabled={!active} className="cursor-pointer rounded-lg bg-zinc-800 hover:bg-zinc-700 disabled:opacity-40 px-3 py-1.5 text-sm">Retry (Esc)</button>
              <label className="flex items-center gap-2 text-xs text-zinc-300 ml-auto cursor-pointer">
                <input type="checkbox" checked={autoNext} onChange={(e) => setAutoNext(e.target.checked)} /> Auto next case
              </label>
            </div>
          </section>

          <aside className="order-2 xl:order-3 min-w-0 space-y-4">
            <section className="bg-zinc-900/75 border border-zinc-800 rounded-2xl p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-semibold">Algorithm</h2>
                <button type="button" onClick={() => setShowAlgorithm((v) => !v)} className="text-sm text-emerald-400 hover:underline cursor-pointer">{showAlgorithm ? "Hide" : "Show"}</button>
              </div>
              {showAlgorithm ? <p className="text-sm font-mono p-3 rounded-lg bg-zinc-950 break-words leading-6">{active?.algorithm ?? "—"}</p>
                : <p className="text-zinc-400 text-sm">Hide the algorithm and solve from memory.</p>}
            </section>

            <section className="bg-zinc-900/75 border border-zinc-800 rounded-2xl p-4 space-y-3">
              <h2 className="font-semibold">Personal statistics</h2>
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-zinc-950 rounded-lg p-3"><div className="text-zinc-400 text-xs">This case</div><div className="font-mono text-xl">{currentHistory.length} attempts</div></div>
                <div className="bg-zinc-950 rounded-lg p-3"><div className="text-zinc-400 text-xs">{mode} total</div><div className="font-mono text-xl">{history.length} attempts</div></div>
                <div className="bg-zinc-950 rounded-lg p-3"><div className="text-zinc-400 text-xs">This case PB</div><div className="font-mono text-xl">{personalBest !== null ? fmtTime(personalBest) : "—"}</div></div>
                <div className="bg-zinc-950 rounded-lg p-3"><div className="text-zinc-400 text-xs">Last 5 avg.</div><div className="font-mono text-xl">{lastFiveAvg !== null ? fmtTime(lastFiveAvg) : "—"}</div></div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div className="bg-zinc-950 rounded-lg p-3"><div className="text-zinc-400 text-xs">This algorithm · average of all attempts</div><div className="font-mono text-lg">{allTimeAvg !== null ? fmtTime(allTimeAvg) : "—"}</div></div>
                <div className="bg-zinc-950 rounded-lg p-3"><div className="text-zinc-400 text-xs">This algorithm · selected Cross average</div><div className="font-mono text-lg">{currentColorAvg !== null ? fmtTime(currentColorAvg) : "—"}</div><div className="text-zinc-400 text-[11px] mt-1">{currentColorHistory.length} attempts</div></div>
              </div>
              <p className="text-xs text-zinc-400">The color average only covers attempts with a recorded Cross color.</p>
            </section>

            <section className="bg-zinc-900/75 border border-zinc-800 rounded-2xl p-4 space-y-2">
              <h2 className="font-semibold">How to practice</h2>
              <p className="text-zinc-400 text-sm">Recognize the case, hide the algorithm and solve it. Every attempt is saved automatically.</p>
              <p className="text-zinc-400 text-xs">Smart pick prioritizes cases based on your performance.</p>
              <p className="text-zinc-400 text-xs">The keys are the same as the Timer; the time starts with the first move. The case resets when the Cross color changes.</p>
            </section>
          </aside>
        </div>

        <section className="border border-zinc-800 rounded-2xl bg-zinc-900/75 p-4 md:p-5 space-y-3">
          <h2 className="text-lg font-semibold">OLL / PLL observations from normal solves</h2>
          <p className="text-xs text-zinc-400">Averages of the measurable OLL and PLL phases in the last 100 solves.</p>
          <div className="grid md:grid-cols-2 gap-3">
            {([ ["OLL", normalOll], ["PLL", normalPll] ] as const).map(([name, report]) => (
              <div key={name} className="rounded-xl bg-zinc-950 border border-zinc-800 p-3 space-y-2">
                <div className="font-semibold">{name} <span className="text-zinc-400 text-xs font-normal">· {report.count} solves</span></div>
                <div className="flex justify-between gap-3 text-sm"><span className="text-zinc-400">Avg. phase time</span><span className="font-mono">{report.avgDurationMs !== null ? fmtTime(report.avgDurationMs) : "—"}</span></div>
                <div className="flex justify-between gap-3 text-sm"><span className="text-zinc-400">Avg. moves</span><span className="font-mono">{report.avgHtm !== null ? report.avgHtm.toFixed(1) : "—"} HTM</span></div>
                <div className="flex justify-between gap-3 text-sm"><span className="text-zinc-400">Avg. time to first move</span><span className="font-mono">{report.avgFirstMoveGapMs !== null ? fmtTime(report.avgFirstMoveGapMs) : "—"}</span></div>
              </div>
            ))}
          </div>
          <p className="text-xs text-zinc-400">The time until the first move also includes preparation and waiting. For per-case details use the Personal OLL/PLL Coach screen.</p>
        </section>
      </div>
    </main>
  );
}
