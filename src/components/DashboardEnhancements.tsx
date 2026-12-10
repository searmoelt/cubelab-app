"use client";

import { useEffect, useRef, useState, useCallback } from "react";
import { getEffectiveDurationMs } from "@/lib/coachAnalytics";
import type { SolveRecord } from "@/types/solve";
import { formatDuration } from "@/lib/formatTime";

export type PersonalBest = { id: string; ms: number };

function validTime(solve: SolveRecord): number | null {
  const ms = getEffectiveDurationMs(solve);
  return ms !== null && Number.isFinite(ms) && ms > 0 ? ms : null;
}

// A new solve must beat a previous valid solve. Ties and DNF never trigger.
export function detectPersonalBest(solve: SolveRecord, previous: readonly SolveRecord[]): PersonalBest | null {
  const ms = validTime(solve);
  if (ms === null) return null;
  let best = Infinity;
  for (const prior of previous) {
    if (prior.id === solve.id) continue;
    const time = validTime(prior);
    if (time !== null) best = Math.min(best, time);
  }
  return Number.isFinite(best) && ms < best ? { id: solve.id, ms } : null;
}

export function usePersonalBest() {
  const [record, setRecord] = useState<PersonalBest | null>(null);
  const timeout = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timeout.current !== null) clearTimeout(timeout.current); }, []);
  const announce = useCallback((solve: SolveRecord, previous: readonly SolveRecord[]) => {
    const next = detectPersonalBest(solve, previous);
    if (timeout.current !== null) clearTimeout(timeout.current);
    setRecord(next);
    if (next) timeout.current = setTimeout(() => setRecord(null), 3000);
  }, []);
  return { record, announce };
}

const STAGES = [
  { name: "Cross", fill: "bg-emerald-500" },
  { name: "F2L", fill: "bg-sky-500" },
  { name: "OLL", fill: "bg-amber-400" },
  { name: "PLL", fill: "bg-purple-500" },
] as const;

// Display-only: normalize the four recorded stages. No inferred missing stages.
export function getCfopMiniSegments(solve: SolveRecord) {
  if (solve.penalty === "DNF" || !solve.cfop) return [];
  const c = solve.cfop;
  const times = [c.cross?.durationMs, c.f2lTotalMs, c.oll?.durationMs, c.pll?.durationMs];
  if (!times.every((n): n is number => typeof n === "number" && Number.isFinite(n) && n >= 0)) return [];
  const total = times.reduce((a, b) => a + b, 0);
  if (total <= 0) return [];
  return STAGES.map((stage, i) => ({ ...stage, ms: times[i], pct: times[i] / total * 100 }));
}

export function CfopMiniBar({ solve }: { solve: SolveRecord }) {
  const segments = getCfopMiniSegments(solve);
  if (!segments.length) return null;
  const description = segments.map(s => `${s.name}: ${formatDuration(s.ms)}`).join(" · ");
  return (
    <div role="img" aria-label={`${description}. Distribution within the four CFOP phases.`}
      title={`${description} — excluding AUF and penalties`} className="flex h-1 w-full overflow-hidden rounded-full bg-zinc-800">
      {segments.map(s => <span key={s.name} className={`${s.fill} shrink-0`} style={{ width: `${s.pct}%` }} />)}
    </div>
  );
}

export function FocusToggle({ active, onToggle }: { active: boolean; onToggle: () => void }) {
  return (
    <button type="button" aria-pressed={active} onClick={onToggle}
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-lg border px-3 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-emerald-400 ${active ? "border-emerald-500/40 bg-emerald-500/10 text-emerald-300" : "border-zinc-800 bg-zinc-900 text-zinc-400 hover:text-zinc-100"}`}>
      <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="h-3.5 w-3.5">
        {active ? <path d="M4 10h6V4M20 10h-6V4M4 14h6v6M20 14h-6v6" /> : <path d="M10 4H4v6M14 4h6v6M4 14v6h6M20 14v6h-6" />}
      </svg>
      {active ? "Exit focus mode" : "Focus Mode"}
    </button>
  );
}
