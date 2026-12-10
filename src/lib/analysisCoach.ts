import type { SolveRecord } from "@/types/solve";

/**
 * Analysis coach (MVP): only reads the existing solve records.
 * Does not produce unverified algorithm recognition or firm performance conclusions.
 */
export type AdvicePriority = "focus" | "observe" | "good";

export interface CoachAdvice {
  id: string;
  priority: AdvicePriority;
  title: string;
  evidence: string;
  action: string;
}

export interface PhaseSummary {
  id: "cross" | "f2l" | "oll" | "pll";
  label: string;
  averageMs: number;
  averageSharePct: number;
}

export interface TriggerSummary {
  name: string;
  count: number;
  medianExecutionMs: number | null;
}

export interface CoachReport {
  sampleCount: number;
  totalCount: number;
  avgMs: number | null;
  avgTps: number | null;
  avgHtm: number | null;
  avgPauses: number | null;
  avgRotations: number | null;
  trendPct: number | null;
  phaseSampleCount: number;
  phases: PhaseSummary[];
  triggers: TriggerSummary[];
  advice: CoachAdvice[];
}

const TRIGGERS: Array<{ name: string; moves: string[] }> = [
  { name: "Sexy Move", moves: ["R", "U", "R'", "U'"] },
  { name: "Reverse Sexy", moves: ["R'", "U'", "R", "U"] },
  { name: "Sledgehammer", moves: ["R'", "F", "R", "F'"] },
  { name: "Hedgehammer", moves: ["F", "R'", "F'", "R"] },
  { name: "R U2 R'", moves: ["R", "U2", "R'"] },
  { name: "M U M'", moves: ["M", "U", "M'"] },
];

const average = (vals: number[]): number => vals.reduce((acc, val) => acc + val, 0) / vals.length;

function median(values: number[]): number | null {
  if (!values.length) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

function effectiveDuration(s: SolveRecord): number | null {
  if (s.penalty === "DNF" || !Number.isFinite(s.durationMs) || s.durationMs <= 0) return null;
  return s.durationMs + (s.penalty === "+2" ? 2000 : 0);
}

function saneDuration(ms: unknown, totalMs: number): ms is number {
  return typeof ms === "number" && Number.isFinite(ms) && ms >= 0 && ms <= totalMs * 1.05;
}

function getPhaseData(s: SolveRecord): [number, number, number, number] | null {
  const cfop = s.cfop;
  if (!cfop || !cfop.cross || !cfop.oll || !cfop.pll) return null;
  const cross = cfop.cross.durationMs;
  const f2l = cfop.f2lTotalMs;
  const oll = cfop.oll.durationMs;
  const pll = cfop.pll.durationMs;
  if (![cross, f2l, oll, pll].every((v) => saneDuration(v, s.durationMs))) return null;
  // Only internally consistent analyses are included in the statistics.
  const sum = cross + (f2l as number) + oll + pll;
  if (sum > s.durationMs * 1.05) return null;
  return [cross, f2l as number, oll, pll];
}

function getTriggerSummary(solves: SolveRecord[]): TriggerSummary[] {
  const results: TriggerSummary[] = [];
  for (const trigger of TRIGGERS) {
    let count = 0;
    const executionTimes: number[] = [];
    for (const solve of solves) {
      const moves = solve.moves ?? [];
      for (let i = 0; i + trigger.moves.length <= moves.length; i++) {
        const window = moves.slice(i, i + trigger.moves.length);
        if (!window.every((m, j) => m.move === trigger.moves[j])) continue;
        count++;
        // From the first move to the last; recognition before the first move is not included.
        const gaps = window.slice(1).map((m, j) => m.timestampMs - window[j].timestampMs);
        if (gaps.every((g) => Number.isFinite(g) && g >= 10 && g <= 650)) {
          executionTimes.push(gaps.reduce((sum, gap) => sum + gap, 0));
        }
      }
    }
    if (count > 0) {
      results.push({
        name: trigger.name,
        count,
        medianExecutionMs: executionTimes.length >= 5 ? median(executionTimes) : null,
      });
    }
  }
  return results.sort((a, b) => b.count - a.count);
}

export function buildCoachReport(solves: SolveRecord[], recentLimit = 30): CoachReport {
  const limit = Number.isFinite(recentLimit) ? Math.min(100, Math.max(5, Math.floor(recentLimit))) : 30;
  const all = [...solves]
    .filter((s) => s && Number.isFinite(s.createdAt) && effectiveDuration(s) !== null)
    .sort((a, b) => b.createdAt - a.createdAt);
  const sample = all.slice(0, limit);
  const sampleCount = sample.length;
  const blank: CoachReport = {
    sampleCount,
    totalCount: solves.length,
    avgMs: null,
    avgTps: null,
    avgHtm: null,
    avgPauses: null,
    avgRotations: null,
    trendPct: null,
    phaseSampleCount: 0,
    phases: [],
    triggers: [],
    advice: [],
  };
  if (!sampleCount) {
    blank.advice.push({ id: "empty", priority: "observe", title: "A solve record is needed first", evidence: "There are no valid solve records yet.", action: "Do a few solves on the site; records are analyzed automatically." });
    return blank;
  }

  const durations = sample.map((s) => effectiveDuration(s)!);
  const avgMs = average(durations);
  const avgTps = average(sample.map((s) => Number.isFinite(s.tps) ? s.tps : 0));
  const avgHtm = average(sample.map((s) => Number.isFinite(s.htmCount) ? s.htmCount : 0));
  const avgPauses = average(sample.map((s) => Number.isFinite(s.pauseCount) ? s.pauseCount : 0));
  const avgRotations = average(sample.map((s) => (s.moves ?? []).filter((m) => m.isRotation).length));

  // Compare the last 10 solves with the 10 before them; do not claim a trend from less data.
  const recent10 = sample.slice(0, 10);
  const previous10 = sample.slice(10, 20);
  const trendPct = recent10.length === 10 && previous10.length === 10
    ? ((average(recent10.map((s) => effectiveDuration(s)!)) / average(previous10.map((s) => effectiveDuration(s)!))) - 1) * 100
    : null;

  const validPhaseData = sample.map((s) => ({ solve: s, times: getPhaseData(s) })).filter((item): item is { solve: SolveRecord; times: [number, number, number, number] } => item.times !== null);
  const phases: PhaseSummary[] = [];
  if (validPhaseData.length >= 5) {
    const names: Array<PhaseSummary["id"]> = ["cross", "f2l", "oll", "pll"];
    const labels = ["Cross", "F2L", "OLL", "PLL"];
    for (let i = 0; i < 4; i++) {
      phases.push({
        id: names[i],
        label: labels[i],
        averageMs: average(validPhaseData.map((item) => item.times[i])),
        averageSharePct: average(validPhaseData.map((item) => item.times[i] / item.solve.durationMs * 100)),
      });
    }
  }

  const advice: CoachAdvice[] = [];
  if (sampleCount < 5) {
    advice.push({ id: "sample", priority: "observe", title: "Not enough data yet", evidence: `Finding a personal bottleneck from ${sampleCount} solves is not reliable.`, action: "Collect at least 5–10 solves; preferably look again after 20+ solves." });
  } else {
    if (trendPct !== null && trendPct >= 5) {
      advice.push({ id: "trend", priority: "focus", title: "You have slowed down in recent solves", evidence: `The last 10 solves are on average ${trendPct.toFixed(1)}% slower than the previous 10.`, action: "Do 5 controlled solves; first check whether pauses or the move count increased." });
    } else if (trendPct !== null && trendPct <= -5) {
      advice.push({ id: "trend", priority: "good", title: "You are improving in recent solves", evidence: `The last 10 solves are on average ${Math.abs(trendPct).toFixed(1)}% faster than the previous 10.`, action: "Keep the same method; before adding a new technique, confirm the result over a few more sessions." });
    }
    if (avgPauses >= 2.5) {
      advice.push({ id: "pause", priority: "focus", title: "Your pause count stands out", evidence: `Over the last ${sampleCount} solves there are on average ${avgPauses.toFixed(1)} gaps of 500 ms or more between moves.`, action: "Over 10 solves, focus not on maximum speed but on reducing the long gaps between moves. This metric alone does not prove a lookahead problem." });
    }
    const f2l = phases.find((p) => p.id === "f2l");
    if (f2l && f2l.averageSharePct >= 48) {
      advice.push({ id: "f2l", priority: "focus", title: "F2L takes most of the total time", evidence: `In ${validPhaseData.length} analyzed solves F2L's average share is ${f2l.averageSharePct.toFixed(0)}%.`, action: "Watch the P1–P4 transitions in the replay over 5 solves. Do not draw a firm cause from pairing/insertion times that may be wrong." });
    }
    if (avgRotations >= 3) {
      advice.push({ id: "rotations", priority: "observe", title: "You could review your rotations", evidence: `An average of ${avgRotations.toFixed(1)} virtual cube rotations per solve was recorded.`, action: "Check especially the y rotations in F2L with the replay; test whether reducing rotations really makes you faster." });
    }
    if (avgHtm >= 72) {
      advice.push({ id: "moves", priority: "observe", title: "There may be a move-efficiency opportunity", evidence: `Over the last ${sampleCount} solves there are on average ${avgHtm.toFixed(1)} HTM.`, action: "Go back to two solves and review extra U adjustments or slots that were solved again. HTM alone is not a measure of quality." });
    }
    if (advice.length === 0) {
      advice.push({ id: "stable", priority: "good", title: "No clear bottleneck signal", evidence: `The simple thresholds we chose raised no alarm over ${sampleCount} solves.`, action: "Next step: measure specific OLL/PLL cases in separate drills." });
    }
  }

  const triggers = getTriggerSummary(sample);
  return {
    sampleCount, totalCount: solves.length, avgMs, avgTps, avgHtm, avgPauses, avgRotations,
    trendPct, phaseSampleCount: validPhaseData.length, phases, triggers, advice: advice.slice(0, 4),
  };
}
