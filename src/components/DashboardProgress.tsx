"use client";

import { useMemo, useState } from "react";
import { Activity, ChevronDown, ChevronUp } from "lucide-react";
import { getEffectiveDurationMs } from "@/lib/coachAnalytics";
import type { SolveRecord } from "@/types/solve";
import { formatDuration } from "@/lib/formatTime";

const RANGES = [12, 30, 50] as const;
const seconds = (ms: number) => formatDuration(ms);

export default function DashboardProgress({ solves, onReplay }: {
  solves: SolveRecord[];
  onReplay: (solve: SolveRecord) => void;
}) {
  const [open, setOpen] = useState(false);
  const [limit, setLimit] = useState<(typeof RANGES)[number]>(30);
  const [chosenId, setChosenId] = useState<string | null>(null);

  const data = useMemo(() => solves.slice(0, limit).reverse().map(solve => {
    const ms = getEffectiveDurationMs(solve);
    return { solve, ms: ms !== null && Number.isFinite(ms) && ms > 0 ? ms : null };
  }), [solves, limit]);
  const valid = data.flatMap(d => d.ms === null ? [] : [d.ms]);
  const best = valid.length ? Math.min(...valid) : null;
  const worst = valid.length ? Math.max(...valid) : null;
  const mean = valid.length ? valid.reduce((sum, n) => sum + n, 0) / valid.length : null;
  const selected = data.find(d => d.solve.id === chosenId) ?? data.at(-1);
  const low = best === null ? 0 : Math.max(0, Math.floor((best - 500) / 1000) * 1000);
  const high = worst === null ? 1000 : Math.max(low + 2000, Math.ceil((worst + 500) / 1000) * 1000);
  // Symmetric plot area: equal 64px side margins (left holds the axis labels) and an equal inset at both ends of the line.
  const PLOT_L = 64, PLOT_R = 696, INSET = 24;
  const x = (i: number) => data.length <= 1 ? (PLOT_L + PLOT_R) / 2 : PLOT_L + INSET + i * (PLOT_R - PLOT_L - 2 * INSET) / (data.length - 1);
  const y = (ms: number) => 20 + (high - ms) * 136 / (high - low);
  const segments: string[] = [];
  let segment = "";
  data.forEach((d, i) => {
    if (d.ms === null) { if (segment) segments.push(segment); segment = ""; return; }
    segment += `${segment ? " L" : "M"}${x(i)} ${y(d.ms)}`;
  });
  if (segment) segments.push(segment);

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900/60" aria-label="Solve performance">
      <button type="button" aria-expanded={open} aria-controls="session-progress-content" onClick={() => setOpen(v => !v)}
        className="flex w-full items-center justify-between gap-3 rounded-xl p-4 text-left hover:bg-zinc-800/30 focus-visible:outline-2 focus-visible:outline-emerald-400">
        <span className="flex min-w-0 items-center gap-3">
          <Activity className="h-5 w-5 shrink-0 text-emerald-400" />
          <span><span className="block text-sm font-semibold text-zinc-100">Performance Chart</span>
            <span className="mt-0.5 block text-xs text-zinc-400">Track your solve times and open past replays.</span></span>
        </span>
        {open ? <ChevronUp className="h-4 w-4 shrink-0 text-zinc-400" /> : <ChevronDown className="h-4 w-4 shrink-0 text-zinc-400" />}
      </button>
      {open && <div id="session-progress-content" className="space-y-4 border-t border-zinc-800 p-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="text-xs text-zinc-400">Last {data.length} records · {valid.length} valid times</span>
          <div className="flex gap-1 rounded-lg border border-zinc-800 bg-zinc-950 p-1" aria-label="Chart range">
            {RANGES.map(n => <button key={n} type="button" aria-pressed={limit === n} onClick={() => setLimit(n)}
              className={`rounded-md px-3 py-1 text-xs font-mono ${limit === n ? "bg-zinc-800 text-emerald-300" : "text-zinc-400 hover:text-zinc-100"}`}>{n}</button>)}
          </div>
        </div>
        <div className="grid grid-cols-3 gap-2 font-mono">
          {[{ label: "Best", ms: best, color: "text-emerald-400" }, { label: "Arithmetic mean", ms: mean, color: "text-zinc-100" }, { label: "Slowest", ms: worst, color: "text-zinc-200" }].map(s =>
            <div key={s.label} className="min-w-0 rounded-lg border border-zinc-800 bg-zinc-950/80 p-2.5 sm:p-3">
              <div className="text-[10px] text-zinc-400">{s.label}</div><div className={`mt-1 break-words text-sm font-bold tabular-nums sm:text-lg ${s.color}`}>{s.ms === null ? "—" : seconds(s.ms)}</div>
            </div>)}
        </div>
        {valid.length ? <div className="rounded-lg border border-zinc-800 bg-zinc-950 p-2">
          <svg viewBox="0 0 760 194" className="block h-auto w-full" role="img" aria-label="Valid solve times, oldest to newest; a lower value is better">
            {[0, 1, 2, 3, 4].map(i => { const ms = high - i * (high - low) / 4; return <g key={i}><line x1={PLOT_L} x2={PLOT_R} y1={y(ms)} y2={y(ms)} stroke="#27272a" strokeDasharray="3 4"/><text x="56" y={y(ms) + 4} textAnchor="end" fontSize="11" fill="#a1a1aa">{formatDuration(ms, 1)}</text></g>; })}
            {mean !== null && <line x1={PLOT_L} x2={PLOT_R} y1={y(mean)} y2={y(mean)} stroke="#71717a" strokeDasharray="6 4" />}
            {segments.map((d, i) => <path key={i} d={d} fill="none" stroke="#34d399" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />)}
            {data.map((d, i) => d.ms === null ? <g key={d.solve.id}><path d={`M${x(i)-3} 164l6 6m-6 0l6 -6`} stroke="#f87171" strokeWidth="1.5"/><title>{d.solve.penalty === "DNF" ? "DNF" : "Invalid time"}</title></g> : <circle key={d.solve.id} cx={x(i)} cy={y(d.ms)} r={selected?.solve.id === d.solve.id ? 5 : 3.2} fill={d.solve.penalty === "+2" ? "#fbbf24" : "#34d399"} stroke="#09090b" strokeWidth="1"><title>{seconds(d.ms)}{d.solve.penalty === "+2" ? " (+2 included)" : ""}</title></circle>)}
            <text x={PLOT_L} y="188" fontSize="10" fill="#a1a1aa">Old</text><text x={PLOT_R} y="188" textAnchor="end" fontSize="10" fill="#a1a1aa">New</text>
          </svg>
          <div className="flex flex-wrap gap-x-4 gap-y-1 px-2 pb-1 text-[10px] text-zinc-400"><span className="text-emerald-400">● Valid</span><span className="text-amber-300">● +2 included</span><span className="text-red-400">× Invalid / DNF</span><span>– – Average</span></div>
        </div> : <p className="rounded-lg border border-dashed border-zinc-800 p-4 text-center text-xs text-zinc-400">A valid solve is needed for the chart.</p>}
        {!!data.length && <div className="space-y-2">
          <div className="flex flex-wrap gap-1.5" aria-label="Select solve">
            {data.map((d, i) => <button key={d.solve.id} type="button" title={d.ms === null ? "No valid time" : seconds(d.ms)} aria-pressed={selected?.solve.id === d.solve.id} onClick={() => setChosenId(d.solve.id)} className={`rounded-md border px-2 py-1 text-[10px] font-mono ${selected?.solve.id === d.solve.id ? "border-emerald-500/60 bg-emerald-500/10 text-emerald-300" : "border-zinc-800 bg-zinc-950 text-zinc-400 hover:text-zinc-100"}`}>#{i + 1}</button>)}
          </div>
          {selected && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-zinc-800 bg-zinc-950 p-3 text-xs">
            <div className="flex flex-wrap gap-3 font-mono"><span className="font-bold text-zinc-100">{selected.ms === null ? (selected.solve.penalty === "DNF" ? "DNF" : "—") : seconds(selected.ms)}</span><span className="text-zinc-400">{selected.solve.htmCount} HTM</span><span className="text-sky-300">{selected.solve.tps} TPS</span></div>
            <button type="button" onClick={() => onReplay(selected.solve)} disabled={!selected.solve.moves?.length} className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 font-medium text-emerald-300 hover:bg-emerald-500/20 disabled:opacity-40">Watch replay</button>
          </div>}
        </div>}
      </div>}
    </section>
  );
}
