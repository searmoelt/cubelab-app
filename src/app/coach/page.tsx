"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { buildCoachReport } from "@/lib/analysisCoach";
import { SharedSolveBanner } from "@/components/SharedSolveBanner";
import { readSolveSource } from "@/lib/solveSource";
import type { SolveRecord } from "@/types/solve";
import { formatDuration } from "@/lib/formatTime";


const toSeconds = (ms: number | null) => ms === null ? "—" : formatDuration(ms);

export default function CoachPage() {
  const [solves, setSolves] = useState<SolveRecord[]>([]);
  const [limit, setLimit] = useState(30);
  const [status, setStatus] = useState("Reading data…");
  const [shared, setShared] = useState(false);

  const load = useCallback(async () => {
    try {
      const source = await readSolveSource();
      setShared(source.shared);
      const stored = source.raw;
      if (!stored) {
        setSolves([]);
        setStatus("No solve records yet.");
        return;
      }
      const parsed: unknown = JSON.parse(stored);
      if (!Array.isArray(parsed)) throw new Error("The record format is not an array.");
      setSolves(parsed.filter((s): s is SolveRecord =>
        Boolean(s && typeof s === "object" && typeof s.durationMs === "number" && Array.isArray(s.moves) && typeof s.createdAt === "number")
      ));
      setStatus(source.shared ? "Showing the shared solve." : "Records are up to date.");
    } catch (error) {
      setStatus(error instanceof Error ? `Could not read the data: ${error.message}` : "Could not read the data.");
    }
  }, []);

  // eslint-disable-next-line react-hooks/set-state-in-effect -- Restore browser-only records after hydration.
  useEffect(() => { void load(); }, [load]);
  const report = useMemo(() => buildCoachReport(solves, limit), [solves, limit]);

  return (
    <main className="min-h-[calc(100dvh-6rem)] bg-zinc-950 text-zinc-100 p-4 md:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <SharedSolveBanner shared={shared} />
        <header className="flex flex-wrap gap-4 justify-between items-center border-b border-zinc-800 pb-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">General <span className="text-emerald-400">Analysis</span></h1>
            <p className="text-zinc-400 text-sm mt-1">Review your solve performance and set your training priorities.</p>
          </div>
          <button type="button" onClick={() => void load()} className="rounded-lg border border-zinc-700 bg-zinc-900 hover:bg-zinc-800 px-4 py-2 text-sm cursor-pointer">Refresh data</button>
        </header>

        <section className="bg-zinc-900/60 border border-zinc-800 rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
          <p className="text-sm text-zinc-400">{status}</p>
          <div className="flex gap-2 items-center">
            <span className="text-sm text-zinc-400">Sample</span>
            <select aria-label="Number of solves reviewed" value={limit} onChange={(e) => setLimit(Number(e.target.value))} className="bg-zinc-950 border border-zinc-700 rounded-md p-2 text-sm">
              <option value={10}>Last 10</option><option value={30}>Last 30</option><option value={50}>Last 50</option><option value={100}>Last 100</option>
            </select>
          </div>
        </section>

        <section className="grid grid-cols-2 md:grid-cols-5 gap-3">
          {[
            ["Analyzed", `${report.sampleCount} solves`],
            ["Average time", toSeconds(report.avgMs)],
            ["Average TPS", report.avgTps?.toFixed(2) ?? "—"],
            ["Average HTM", report.avgHtm?.toFixed(1) ?? "—"],
            ["Pauses / solve", report.avgPauses?.toFixed(1) ?? "—"],
          ].map(([label, value]) => (
            <div key={label} className="bg-zinc-900 border border-zinc-800 rounded-xl p-3">
              <p className="text-xs text-zinc-400">{label}</p>
              <p className="text-xl font-mono font-semibold mt-2">{value}</p>
            </div>
          ))}
        </section>

        <section className="grid grid-cols-1 md:grid-cols-2 gap-4">
          <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-5 space-y-4">
            <h2 className="font-semibold text-lg">Coach observations</h2>
            {report.advice.map((a) => (
              <div key={a.id} className="border-l-2 border-emerald-500/60 bg-zinc-950/60 p-3 rounded-r-md">
                <h3 className="font-medium text-sm">{a.title}</h3>
                <p className="text-xs text-zinc-300 mt-1">{a.evidence}</p>
                <p className="text-xs text-emerald-300 mt-2">Antrenman: {a.action}</p>
              </div>
            ))}
            {report.trendPct !== null && <p className="text-xs text-zinc-400">Last 10 / previous 10 time difference: <strong className={report.trendPct < 0 ? "text-emerald-400" : "text-amber-400"}>{report.trendPct > 0 ? "+" : ""}{report.trendPct.toFixed(1)}%</strong> (negative = faster)</p>}
          </div>

          <div className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-5 space-y-3">
            <h2 className="font-semibold text-lg">CFOP phase distribution</h2>
            <p className="text-xs text-zinc-400">{report.phaseSampleCount} solves that could be parsed reliably were used.</p>
            {report.phases.length ? report.phases.map((phase) => (
              <div key={phase.id} className="space-y-1">
                <div className="flex justify-between text-sm"><span>{phase.label}</span><span className="font-mono">{toSeconds(phase.averageMs)} · {phase.averageSharePct.toFixed(0)}%</span></div>
                <div className="bg-zinc-800 h-2 rounded-full overflow-hidden"><div className="bg-sky-400 h-full rounded-full" style={{ width: `${Math.min(100, phase.averageSharePct)}%` }}/></div>
              </div>
            )) : <p className="text-sm text-zinc-400">At least 5 valid CFOP analyses are needed to show this distribution reliably.</p>}
          </div>
        </section>

        <section className="bg-zinc-900/70 border border-zinc-800 rounded-xl p-5 space-y-3">
          <h2 className="font-semibold text-lg">Keyboard trigger profile</h2>
          <p className="text-xs text-zinc-400">Median time between the first and last move of keyboard combinations.</p>
          {report.triggers.length ? <div className="grid md:grid-cols-2 gap-2">
            {report.triggers.map((trigger) => <div key={trigger.name} className="flex items-center justify-between gap-2 bg-zinc-950/60 rounded-lg border border-zinc-800 p-3 text-sm">
              <span>{trigger.name}</span>
              <span className="text-zinc-400 font-mono whitespace-nowrap">{trigger.count} times · {trigger.medianExecutionMs === null ? "insufficient data" : `${formatDuration(trigger.medianExecutionMs)} median`}</span>
            </div>)}
          </div> : <p className="text-sm text-zinc-400">No known trigger patterns yet.</p>}
        </section>
      </div>
    </main>
  );
}
