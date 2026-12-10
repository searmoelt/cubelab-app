import type { SolveRecord, CfopStageMetric } from "@/types/solve";

export interface StageAverages {
  sampleCount: number;
  avgCrossMs: number;
  avgCrossHtm: number;
  avgF2lMs: number;
  avgF2lHtm: number;
  avgPair1TotalMs: number;
  avgPair2Ms: number | null;
  avgPair3Ms: number | null;
  avgPair4Ms: number | null;
  avgLlMs: number;
  avgOllMs: number | null;
  avgPllMs: number | null;
}

export interface SessionStats {
  pbMs: number | null;
  ao5: number | "DNF" | null;
  ao12: number | "DNF" | null;
  avgTps: number;
  avgHtm: number;
  stageAverages: StageAverages | null;
}

export interface CoachInsight {
  type: "warning" | "tip" | "strength";
  title: string;
  description: string;
}

export function getEffectiveDurationMs(solve: SolveRecord): number | null {
  if (solve.penalty === "DNF") return null;
  if (solve.penalty === "+2") return solve.durationMs + 2000;
  return solve.durationMs;
}

function calculateWcaAverageWithDnf(solvesSlice: SolveRecord[]): number | "DNF" | null {
  if (solvesSlice.length < 3) return null;

  const dnfCount = solvesSlice.filter((s) => s.penalty === "DNF").length;
  if (dnfCount >= 2) return "DNF";

  const numericValues = solvesSlice.map((s) =>
    s.penalty === "DNF" ? Number.POSITIVE_INFINITY : getEffectiveDurationMs(s)!
  );

  const sorted = [...numericValues].sort((a, b) => a - b);
  const trimmed = sorted.slice(1, -1);
  const sum = trimmed.reduce((acc, val) => acc + val, 0);
  return sum / trimmed.length;
}

function averageNonSkipValues(values: (number | null | undefined)[]): number | null {
  const valid = values.filter((v): v is number => typeof v === "number" && v > 0);
  if (valid.length === 0) return null;
  return valid.reduce((acc, v) => acc + v, 0) / valid.length;
}

function getPairTotalFromSolve(
  solve: SolveRecord,
  pairIndex: number
): { durationMs: number | null; htmCount: number; isXCross?: boolean } | null {
  const cfop = solve.cfop;
  if (!cfop) return null;

  if (cfop.f2lPairs && cfop.f2lPairs.length > 0) {
    const pair = cfop.f2lPairs[pairIndex];
    if (!pair) return null;
    return {
      durationMs: pair.totalDurationMs,
      htmCount: pair.totalHtmCount,
      isXCross: pair.isXCross,
    };
  }

  // Compatibility with the old format
  if (pairIndex === 0) {
    const p1 = cfop.f2lPair1Pairing;
    const i1 = cfop.f2lPair1Insertion;
    if (!p1 && !i1) return null;
    return {
      durationMs: (p1?.durationMs ?? 0) + (i1?.durationMs ?? 0),
      htmCount: (p1?.htmCount ?? 0) + (i1?.htmCount ?? 0),
    };
  }
  const legacyMap: Record<number, CfopStageMetric | null | undefined> = {
    1: cfop.f2lPair2,
    2: cfop.f2lPair3,
    3: cfop.f2lPair4,
  };
  const m = legacyMap[pairIndex];
  if (!m) return null;
  return { durationMs: m.durationMs, htmCount: m.htmCount };
}

function computeStageAverages(solves: SolveRecord[]): StageAverages | null {
  const validSolves = solves.filter(
    (s) => s.penalty !== "DNF" && s.cfop && s.cfop.cross && s.cfop.oll && s.cfop.pll
  );

  if (validSolves.length === 0) return null;

  let totalCrossMs = 0;
  let totalCrossHtm = 0;
  let totalF2lMs = 0;
  let totalF2lHtm = 0;
  let totalLlMs = 0;

  const p1List: (number | null)[] = [];
  const p2List: (number | null)[] = [];
  const p3List: (number | null)[] = [];
  const p4List: (number | null)[] = [];

  for (const s of validSolves) {
    const cfop = s.cfop!;
    totalCrossMs += cfop.cross!.durationMs;
    totalCrossHtm += cfop.cross!.htmCount;

    const p1 = getPairTotalFromSolve(s, 0);
    const p2 = getPairTotalFromSolve(s, 1);
    const p3 = getPairTotalFromSolve(s, 2);
    const p4 = getPairTotalFromSolve(s, 3);

    // X-Cross or non-computable (null / 0h) pairs are not included in the single average
    p1List.push(p1 && !p1.isXCross && p1.htmCount > 0 ? p1.durationMs : null);
    p2List.push(p2 && !p2.isXCross && p2.htmCount > 0 ? p2.durationMs : null);
    p3List.push(p3 && !p3.isXCross && p3.htmCount > 0 ? p3.durationMs : null);
    p4List.push(p4 && !p4.isXCross && p4.htmCount > 0 ? p4.durationMs : null);

    // The overall F2L time is taken directly from the Cross end -> F2L end range
    const solveF2lMs =
      typeof cfop.f2lTotalMs === "number"
        ? cfop.f2lTotalMs
        : (p1?.durationMs ?? 0) +
          (p2?.durationMs ?? 0) +
          (p3?.durationMs ?? 0) +
          (p4?.durationMs ?? 0);

    totalF2lMs += solveF2lMs;
    totalF2lHtm +=
      (p1?.htmCount ?? 0) +
      (p2?.htmCount ?? 0) +
      (p3?.htmCount ?? 0) +
      (p4?.htmCount ?? 0);

    totalLlMs += (cfop.oll?.durationMs ?? 0) + (cfop.pll?.durationMs ?? 0);
  }

  const n = validSolves.length;

  return {
    sampleCount: n,
    avgCrossMs: totalCrossMs / n,
    avgCrossHtm: Math.round(totalCrossHtm / n),
    avgF2lMs: totalF2lMs / n,
    avgF2lHtm: Math.round(totalF2lHtm / n),
    avgPair1TotalMs: averageNonSkipValues(p1List) ?? 0,
    avgPair2Ms: averageNonSkipValues(p2List),
    avgPair3Ms: averageNonSkipValues(p3List),
    avgPair4Ms: averageNonSkipValues(p4List),
    avgLlMs: totalLlMs / n,
    avgOllMs: averageNonSkipValues(
      validSolves.map((s) => (s.cfop?.oll && s.cfop.oll.htmCount > 0 ? s.cfop.oll.durationMs : null))
    ),
    avgPllMs: averageNonSkipValues(
      validSolves.map((s) => (s.cfop?.pll && s.cfop.pll.htmCount > 0 ? s.cfop.pll.durationMs : null))
    ),
  };
}

export function computeSessionStats(solves: SolveRecord[]): SessionStats {
  if (solves.length === 0) {
    return {
      pbMs: null,
      ao5: null,
      ao12: null,
      avgTps: 0,
      avgHtm: 0,
      stageAverages: null,
    };
  }

  const validDurations = solves
    .map(getEffectiveDurationMs)
    .filter((d): d is number => d !== null);

  const pbMs = validDurations.length > 0 ? Math.min(...validDurations) : null;

  const last5 = solves.slice(0, 5);
  const last12 = solves.slice(0, 12);

  const ao5 = last5.length === 5 ? calculateWcaAverageWithDnf(last5) : null;
  const ao12 = last12.length === 12 ? calculateWcaAverageWithDnf(last12) : null;

  const validSolves = solves.filter((s) => s.penalty !== "DNF");
  const avgTps =
    validSolves.length > 0
      ? Number(
          (validSolves.reduce((acc, s) => acc + s.tps, 0) / validSolves.length).toFixed(2)
        )
      : 0;
  const avgHtm =
    validSolves.length > 0
      ? Math.round(
          validSolves.reduce((acc, s) => acc + s.htmCount, 0) / validSolves.length
        )
      : 0;

  const stageAverages = computeStageAverages(solves);

  return { pbMs, ao5, ao12, avgTps, avgHtm, stageAverages };
}

export function generateCoachInsights(solves: SolveRecord[]): CoachInsight[] {
  const validSolves = solves.filter((s) => s.penalty !== "DNF");
  if (validSolves.length === 0) return [];

  const recent = validSolves.slice(0, 5);
  const insights: CoachInsight[] = [];

  const avgPauses =
    recent.reduce((acc, s) => acc + s.pauseCount, 0) / recent.length;
  const avgMaxPause =
    recent.reduce((acc, s) => acc + s.maxPauseMs, 0) / recent.length;
  const avgHtm =
    recent.reduce((acc, s) => acc + s.htmCount, 0) / recent.length;
  const avgTps =
    recent.reduce((acc, s) => acc + s.tps, 0) / recent.length;

  const avgRotations =
    recent.reduce(
      (acc, s) => acc + s.moves.filter((m) => m.isRotation).length,
      0
    ) / recent.length;

  if (avgPauses >= 2.5 || avgMaxPause >= 900) {
    insights.push({
      type: "warning",
      title: "Lookahead & Pause Bottleneck",
      description: `Over the last ${recent.length} solves you paused for more than 500ms an average of ${avgPauses.toFixed(
        1
      )} times (longest wait avg. ${Math.round(
        avgMaxPause
      )}ms). While inserting a pair, shifting your eyes to the next piece early and cutting turning speed by 15% directly brings your time down.`,
    });
  } else {
    insights.push({
      type: "strength",
      title: "Smooth Lookahead Tempo",
      description: `Over the last ${recent.length} solves you paused only ${avgPauses.toFixed(
        1
      )} times on average. Your flow between moves is quite even.`,
    });
  }

  if (avgHtm > 75) {
    insights.push({
      type: "tip",
      title: "Move Efficiency (HTM Optimization)",
      description: `You use an average of ${Math.round(
        avgHtm
      )} HTM moves per solve (ideal CFOP target is 55–65 HTM). When building F2L pairs, focus on cutting unnecessary U adjustment moves and two-way searches.`,
    });
  } else if (avgHtm > 0) {
    insights.push({
      type: "strength",
      title: "High Move Efficiency",
      description: `With an average of ${Math.round(
        avgHtm
      )} HTM you produce quite economical and direct solves.`,
    });
  }

  if (avgRotations >= 3.5) {
    insights.push({
      type: "tip",
      title: "Too Many Cube Rotations",
      description: `You rotate the cube an average of ${avgRotations.toFixed(
        1
      )} times per solve. Filling the back slots (BL/BR) with R, L and U moves without rotating prevents TPS loss.`,
    });
  }

  if (avgTps >= 5.0) {
    insights.push({
      type: "strength",
      title: "Strong Finger Speed (TPS)",
      description: `With an average of ${avgTps.toFixed(
        2
      )} TPS you have a high turning speed. Combined with low pauses, the sub-10/sub-12 barrier is easily broken.`,
    });
  }

  return insights.slice(0, 3);
}