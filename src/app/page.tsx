"use client";

import React, { useState, useEffect, useMemo, useRef, useCallback } from "react";
import CubeWorkspace from "@/components/CubeWorkspace";
import SolveReplayModal from "@/components/SolveReplayModal";
import DashboardProgress from "@/components/DashboardProgress";
import { CfopMiniBar, FocusToggle, usePersonalBest } from "@/components/DashboardEnhancements";
import {
  computeSessionStats,
  getEffectiveDurationMs,
} from "@/lib/coachAnalytics";
import { analyzeCfopSolve, CFOP_ANALYSIS_VERSION } from "@/lib/cfopAnalyzer";
import type { SolveRecord, SolvePenalty } from "@/types/solve";
import {
  Play,
  Trash2,
  Trophy,
  Activity,
  Layers,
  History,
} from "lucide-react";
import { formatDuration } from "@/lib/formatTime";

const STORAGE_KEY = "rubiks_ai_coach_solves_v1";

function formatAverageValue(val: number | "DNF" | null): string {
  if (val === null) return "--.--";
  if (val === "DNF") return "DNF";
  return formatDuration(val);
}

function formatSolveDisplayTime(solve: SolveRecord): string {
  if (solve.penalty === "DNF") return "DNF";
  const effective = getEffectiveDurationMs(solve)!;
  const formatted = formatDuration(effective);
  return solve.penalty === "+2" ? `${formatted}+` : formatted;
}

function formatStageDuration(metric: { durationMs: number; htmCount: number }): string {
  if (metric.durationMs <= 0 || metric.htmCount === 0) return "Skip";
  return formatDuration(metric.durationMs);
}

// Reanalyzes saved solves whose analysis rules are outdated with the new rules (moves and scramble stay in the record).
async function reanalyzeStaleSolves(list: SolveRecord[]): Promise<Map<string, SolveRecord["cfop"]>> {
  const updated = new Map<string, SolveRecord["cfop"]>();
  for (const s of list) {
    if (s.cfopVersion === CFOP_ANALYSIS_VERSION || !s.moves?.length) continue;
    try {
      const result = await analyzeCfopSolve(s.scramble, s.moves, s.durationMs);
      // A failed analysis (undefined) does not move a record with an old analysis to the new version; it is retried on the next load.
      if (result || !s.cfop) updated.set(s.id, result);
    } catch {
      // If the analysis fails, the old record stays as it is
    }
  }
  return updated;
}

export default function Home() {
  const [solves, setSolves] = useState<SolveRecord[]>([]);
  const [selectedSolve, setSelectedSolve] = useState<SolveRecord | null>(null);
  const [isLoaded, setIsLoaded] = useState<boolean>(false);
  const [focusMode, setFocusMode] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const historyRef = useRef<SolveRecord[]>([]);
  const { record: newPersonalBest, announce: announcePersonalBest } = usePersonalBest();

  useEffect(() => { historyRef.current = solves; }, [solves]);

  /* eslint-disable react-hooks/set-state-in-effect -- Hydrate saved solves before enabling persistence. */
  useEffect(() => {
    let cancelled = false;
    try {
      const saved = localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as SolveRecord[];
        setSolves(parsed);
        void reanalyzeStaleSolves(parsed).then((updated) => {
          if (cancelled || updated.size === 0) return;
          setSolves((prev) =>
            prev.map((s) =>
              updated.has(s.id)
                ? { ...s, cfop: updated.get(s.id) ?? s.cfop, cfopVersion: CFOP_ANALYSIS_VERSION }
                : s
            )
          );
        });
      }
    } catch {
      // If a record is corrupted, skip silently
    } finally {
      setIsLoaded(true);
    }
    return () => {
      cancelled = true;
    };
  }, []);
  /* eslint-enable react-hooks/set-state-in-effect */

  useEffect(() => {
    if (!isLoaded) return;
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(solves));
      // eslint-disable-next-line react-hooks/set-state-in-effect -- The save result is shown to the user.
      setStorageFailed(false);
    } catch {
      // If storage is full the user is warned; if the page is refreshed the latest solves may be lost.
      setStorageFailed(true);
    }
  }, [solves, isLoaded]);

  const stats = useMemo(() => computeSessionStats(solves), [solves]);

  const handleSolveComplete = useCallback((solve: SolveRecord) => {
    announcePersonalBest(solve, historyRef.current);
    historyRef.current = [solve, ...historyRef.current];
    setSolves((prev) => [solve, ...prev]);
  }, [announcePersonalBest]);

  const handleSetPenalty = (id: string, penalty: SolvePenalty) => {
    setSolves((prev) =>
      prev.map((s) => (s.id === id ? { ...s, penalty } : s))
    );
  };

  const handleDeleteSolve = (id: string) => {
    setSolves((prev) => prev.filter((s) => s.id !== id));
    if (selectedSolve?.id === id) setSelectedSolve(null);
  };

  const stagePercentages = useMemo(() => {
    const sa = stats.stageAverages;
    if (!sa) return null;
    const ollVal = sa.avgOllMs ?? 0;
    const pllVal = sa.avgPllMs ?? 0;
    const total = sa.avgCrossMs + sa.avgF2lMs + ollVal + pllVal;
    if (total <= 0) return null;
    const crossPct = Math.round((sa.avgCrossMs / total) * 100);
    const f2lPct = Math.round((sa.avgF2lMs / total) * 100);
    const ollPct = Math.round((ollVal / total) * 100);
    return {
      crossPct,
      f2lPct,
      ollPct,
      pllPct: Math.max(0, 100 - crossPct - f2lPct - ollPct),
    };
  }, [stats.stageAverages]);

  // Both modes use the same tracks, so the cube never moves or resizes.
  const dashboardColumns = "lg:grid-cols-[270px_minmax(0,1fr)_310px] xl:grid-cols-[290px_minmax(0,1fr)_340px]";

  return (
    <main data-cubelab-dashboard className="min-h-[calc(100vh-3.5rem)] bg-zinc-950 text-zinc-100 px-4 py-4 md:px-6">
      <style>{`html:has([data-cubelab-dashboard]) { scrollbar-gutter: stable; }`}</style>
      <div className="mx-auto max-w-[1560px] space-y-4">
        {storageFailed && (
          <div role="alert" className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-2 text-sm text-amber-200">
            Solves could not be saved to browser storage (storage may be full). If you refresh the page your latest solves may be lost.
            You can free up space by deleting old solves.
          </div>
        )}
        {/* Centered compact HUD bar */}
        <div className={`grid grid-cols-1 gap-4 items-center ${dashboardColumns}`}>
          <div className="flex justify-end lg:col-start-3 lg:row-start-1 lg:justify-start">
            <FocusToggle active={focusMode} onToggle={() => setFocusMode(v => !v)} />
          </div>
        <section
          aria-hidden={focusMode}
          aria-label="Session statistics"
          className={`${focusMode ? "invisible" : ""} flex lg:col-start-2 lg:row-start-1 min-w-0 w-full flex-wrap items-center justify-center gap-x-6 gap-y-2 rounded-xl border border-zinc-800/90 bg-zinc-900/60 px-5 py-2.5 font-mono text-sm`}
        >
          <div className="flex items-center gap-1.5">
            <Trophy className="h-3.5 w-3.5 text-amber-400" />
            <span className="font-sans text-xs text-zinc-400">PB</span>
            <span className="font-bold text-emerald-400">{formatAverageValue(stats.pbMs)}</span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="font-sans text-xs text-zinc-400">Ao5</span>
            <span className={`font-bold ${stats.ao5 === "DNF" ? "text-red-400" : "text-zinc-100"}`}>
              {formatAverageValue(stats.ao5)}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="font-sans text-xs text-zinc-400">Ao12</span>
            <span className={`font-bold ${stats.ao12 === "DNF" ? "text-red-400" : "text-zinc-100"}`}>
              {formatAverageValue(stats.ao12)}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <Activity className="h-3.5 w-3.5 text-sky-400" />
            <span className="font-sans text-xs text-zinc-400">TPS</span>
            <span className="font-bold text-sky-300">
              {stats.avgTps > 0 ? stats.avgTps.toFixed(2) : "--"}
            </span>
          </div>
          <div className="flex items-center gap-1.5">
            <span className="font-sans text-xs text-zinc-400">HTM</span>
            <span className="font-bold text-zinc-200">
              {stats.avgHtm > 0 ? stats.avgHtm : "--"}
            </span>
          </div>

          <span className="hidden h-4 w-px bg-zinc-800 sm:block" aria-hidden="true" />

          <div className="text-xs text-zinc-400">
            <span className="font-semibold text-zinc-200">{solves.length}</span> solves
          </div>
        </section>
        </div>

        {/* 3-column main screen: left CFOP | middle 3D cube | right recent solves */}
        <div className={`grid grid-cols-1 gap-4 items-stretch ${dashboardColumns}`}>
          {/* Left panel: CFOP phase distribution */}
          <aside aria-hidden={focusMode} className={`${focusMode ? "hidden lg:flex lg:invisible" : "flex"} order-2 lg:order-1 lg:col-start-1 lg:row-start-1 flex-col rounded-2xl border border-zinc-800 bg-zinc-900/75 p-4 gap-3.5`}>
            <div className="flex items-center justify-between border-b border-zinc-800/80 pb-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                <Layers className="h-4 w-4 text-emerald-400" />
                <span>CFOP Distribution</span>
              </div>
              {stats.stageAverages && (
                <span className="font-mono text-[11px] text-zinc-400">
                  {stats.stageAverages.sampleCount} solves
                </span>
              )}
            </div>

            {stats.stageAverages && stagePercentages ? (
              <div className="flex flex-1 flex-col gap-3">
                <div className="flex h-2 w-full shrink-0 overflow-hidden rounded-full bg-zinc-950">
                  <div style={{ width: `${stagePercentages.crossPct}%` }} className="bg-emerald-500" />
                  <div style={{ width: `${stagePercentages.f2lPct}%` }} className="bg-sky-500" />
                  <div style={{ width: `${stagePercentages.ollPct}%` }} className="bg-amber-400" />
                  <div style={{ width: `${stagePercentages.pllPct}%` }} className="bg-purple-500" />
                </div>

                <div className="flex flex-1 flex-col gap-2.5 font-mono">
                  {[
                    {
                      label: "Cross",
                      ms: stats.stageAverages.avgCrossMs,
                      pct: stagePercentages.crossPct,
                      color: "text-emerald-400",
                      bar: "bg-emerald-500",
                      detail: `Avg. ${stats.stageAverages.avgCrossHtm} HTM`,
                    },
                    {
                      label: "F2L",
                      ms: stats.stageAverages.avgF2lMs,
                      pct: stagePercentages.f2lPct,
                      color: "text-sky-400",
                      bar: "bg-sky-500",
                      detail: null,
                    },
                    {
                      label: "OLL",
                      ms: stats.stageAverages.avgOllMs,
                      pct: stagePercentages.ollPct,
                      color: "text-amber-300",
                      bar: "bg-amber-400",
                      detail: "Excluding Skip",
                    },
                    {
                      label: "PLL",
                      ms: stats.stageAverages.avgPllMs,
                      pct: stagePercentages.pllPct,
                      color: "text-purple-300",
                      bar: "bg-purple-500",
                      detail: "Excluding Skip",
                    },
                  ].map((st) => (
                    <div
                      key={st.label}
                      className="flex flex-1 flex-col justify-between gap-2.5 rounded-xl border border-zinc-800/80 bg-zinc-950 px-3.5 py-3.5"
                    >
                      <div className="flex items-center justify-between">
                        <span className="text-xs font-medium text-zinc-300">{st.label}</span>
                        <div className="flex items-baseline gap-2">
                          <span className={`text-2xl font-bold tracking-tight tabular-nums ${st.color}`}>
                            {st.ms === null ? "Skip" : formatDuration(st.ms)}
                          </span>
                          <span className="text-[11px] text-zinc-400">{st.pct}%</span>
                        </div>
                      </div>

                      <div className="h-1.5 w-full overflow-hidden rounded-full bg-zinc-900">
                        <div
                          style={{ width: `${st.pct}%` }}
                          className={`h-full rounded-full ${st.bar} opacity-80`}
                        />
                      </div>

                      {st.detail && (
                        <div className="text-[10px] text-zinc-400">{st.detail}</div>
                      )}

                      {st.label === "F2L" && (
                        <div className="grid grid-cols-4 gap-1 pt-1 text-[10px] text-zinc-400">
                          {[
                            stats.stageAverages!.avgPair1TotalMs,
                            stats.stageAverages!.avgPair2Ms,
                            stats.stageAverages!.avgPair3Ms,
                            stats.stageAverages!.avgPair4Ms,
                          ].map((ms, i) => (
                            <div key={i} className="rounded bg-zinc-900 px-1 py-1 text-center">
                              <div className="text-zinc-400">P{i + 1}</div>
                              <div className="text-zinc-200">
                                {ms === null ? "—" : formatDuration(ms, 1)}
                              </div>
                            </div>
                          ))}
                        </div>
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex shrink-0 items-center justify-between rounded-xl border border-zinc-800/70 bg-zinc-950/60 px-3.5 py-2.5 font-mono text-xs">
                  <span className="text-zinc-400">Avg. LL (OLL+PLL)</span>
                  <span className="font-semibold text-zinc-200">
                    {formatDuration(stats.stageAverages.avgLlMs)}
                  </span>
                </div>
              </div>
            ) : (
              <div className="flex flex-1 items-center justify-center py-16 text-center text-xs text-zinc-400">
                At least 1 analyzed solve is needed for the CFOP distribution.
              </div>
            )}
          </aside>

          {/* Middle: 3D cube and timer */}
          <div className="order-1 lg:order-2 lg:col-start-2 lg:row-start-1 min-w-0">
            <CubeWorkspace onSolveComplete={handleSolveComplete} newPersonalBest={newPersonalBest} />
          </div>

          {/* Right panel: Recent solves */}
          <aside aria-hidden={focusMode} className={`${focusMode ? "hidden lg:flex lg:invisible" : "flex"} order-3 lg:col-start-3 lg:row-start-1 min-w-0 flex-col rounded-2xl border border-zinc-800 bg-zinc-900/75 overflow-hidden max-h-[680px] lg:max-h-none lg:min-h-0 lg:[contain:size]`}>
            <div className="flex items-center justify-between border-b border-zinc-800/80 px-4 py-3">
              <div className="flex items-center gap-2 text-xs font-semibold text-zinc-200">
                <History className="h-4 w-4 text-zinc-400" />
                <span>Recent Solves</span>
              </div>
              <span className="text-[11px] font-mono text-zinc-400">OK / +2 / DNF</span>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto p-3 space-y-2 [scrollbar-width:thin] [scrollbar-color:#52525b_#18181b]">
              {solves.length === 0 ? (
                <div className="py-16 text-center text-xs text-zinc-400">
                  No solves yet. Press Space to scramble and start.
                </div>
              ) : (
                solves.map((s) => {
                  const currentPenalty: SolvePenalty = s.penalty ?? "none";
                  return (
                    <div
                      key={s.id}
                      className="rounded-xl border border-zinc-800/80 bg-zinc-950 px-3 py-2.5 space-y-1.5 hover:border-zinc-700 transition"
                    >
                      <div className="flex items-center justify-between gap-2 font-mono text-xs">
                        <div className="flex items-baseline gap-2">
                          <span
                            className={`text-sm font-bold ${
                              currentPenalty === "DNF"
                                ? "text-red-400"
                                : currentPenalty === "+2"
                                ? "text-amber-400"
                                : "text-emerald-400"
                            }`}
                          >
                            {formatSolveDisplayTime(s)}
                          </span>
                          <span className="text-[11px] text-zinc-400">
                            {s.htmCount}h · {s.tps} TPS
                          </span>
                        </div>

                        <div className="flex items-center gap-1">
                          <button
                            onClick={() => setSelectedSolve(s)}
                            className="flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-1 text-[11px] text-emerald-300 border border-emerald-500/30 hover:bg-emerald-500/25 cursor-pointer"
                          >
                            <Play className="h-3 w-3" />
                            <span>Watch</span>
                          </button>
                          <button
                            onClick={() => handleDeleteSolve(s.id)}
                            title="Delete"
                            className="rounded-md p-1 text-zinc-400 hover:bg-red-500/20 hover:text-red-400 cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-2 text-[10px] font-mono">
                        <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-zinc-400">
                          {s.cfop?.cross && <span>C:{formatStageDuration(s.cfop.cross)}</span>}
                          {s.cfop?.f2lTotalMs != null && (
                            <span>F:{formatDuration(s.cfop.f2lTotalMs, 1)}</span>
                          )}
                          {s.cfop?.oll && <span>O:{formatStageDuration(s.cfop.oll)}</span>}
                          {s.cfop?.pll && <span>P:{formatStageDuration(s.cfop.pll)}</span>}
                        </div>

                        <div className="flex items-center gap-0.5 shrink-0">
                          {(["none", "+2", "DNF"] as SolvePenalty[]).map((opt) => (
                            <button
                              key={opt}
                              onClick={() => handleSetPenalty(s.id, opt)}
                              className={`rounded px-1.5 py-0.5 cursor-pointer ${
                                currentPenalty === opt
                                  ? opt === "DNF"
                                    ? "bg-red-500/25 text-red-300 font-bold"
                                    : opt === "+2"
                                    ? "bg-amber-500/25 text-amber-300 font-bold"
                                    : "bg-zinc-800 text-zinc-200 font-semibold"
                                  : "text-zinc-600 hover:text-zinc-300"
                              }`}
                            >
                              {opt === "none" ? "OK" : opt}
                            </button>
                          ))}
                        </div>
                      </div>
                      <CfopMiniBar solve={s} />
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        </div>
        {/* Same grid as the main screen: the chart sits in the middle column, aligned with the cube panel. */}
        <div className={focusMode ? "hidden" : `grid grid-cols-1 gap-4 ${dashboardColumns}`}>
          <div className="min-w-0 lg:col-start-2">
            <DashboardProgress solves={solves} onReplay={setSelectedSolve} />
          </div>
        </div>
      </div>

      {selectedSolve && (
        <SolveReplayModal
          solve={selectedSolve}
          onClose={() => setSelectedSolve(null)}
        />
      )}
    </main>
  );
}
