/**
 * Smart OLL / PLL practice order — fully deterministic statistics + weighted selection.
 * Does not change the OLL/PLL algorithms or the existing record format. Needs no browser API.
 * Times are the app's existing 'first move -> last move' measurement; they are not recognition time.
 */
export type SmartTrainerMode = "OLL" | "PLL";

export interface SmartCase {
  id: string;
  mode: SmartTrainerMode;
}

export interface SmartAttempt {
  caseId: string;
  mode: SmartTrainerMode;
  createdAt: number;
  durationMs: number;
  crossColor?: string;
}

export interface SmartCaseInsight {
  caseId: string;
  mode: SmartTrainerMode;
  totalAttempts: number;
  colorAttempts: number;
  averageMs: number | null;
  recentAverageMs: number | null;
  bestMs: number | null;
  score: number;
  reason: string;
}

export interface SmartPick<T extends SmartCase> {
  selected: T;
  insight: SmartCaseInsight;
}

export interface SmartPickOptions {
  crossColor?: string;
  /** With the most recently selected case first. */
  recentCaseIds?: readonly string[];
  /** RNG that can be controlled in tests [0,1). */
  random?: () => number;
  now?: number;
}

function mean(values: readonly number[]): number | null {
  return values.length ? values.reduce((a, b) => a + b, 0) / values.length : null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function isValidAttempt(x: SmartAttempt): boolean {
  return Number.isFinite(x.durationMs) && x.durationMs > 0 && x.durationMs <= 180_000 &&
    Number.isFinite(x.createdAt) && x.createdAt >= 0;
}

/** Uses each case's own history; does not directly compare PLL and OLL times. */
export function analyzeTrainingCases<T extends SmartCase>(
  cases: readonly T[],
  attempts: readonly SmartAttempt[],
  options: Pick<SmartPickOptions, "crossColor" | "now"> = {},
): SmartCaseInsight[] {
  const now = options.now ?? Date.now();
  const filtered = attempts.filter(isValidAttempt);
  const buckets = new Map<string, SmartAttempt[]>();
  for (const a of filtered) {
    const key = `${a.mode}:${a.caseId}`;
    const arr = buckets.get(key);
    if (arr) arr.push(a);
    else buckets.set(key, [a]);
  }
  for (const values of buckets.values()) values.sort((a, b) => a.createdAt - b.createdAt);

  return cases.map((item) => {
    const all = buckets.get(`${item.mode}:${item.id}`) ?? [];
    const scoped = options.crossColor ? all.filter((x) => x.crossColor === options.crossColor) : all;
    // Keep learning from the global history until enough repetitions exist in that color.
    // Especially, do not ignore the whole history because old V1 records have no crossColor.
    const basis = options.crossColor && scoped.length >= 3 ? scoped : all;
    const n = basis.length;
    const durations = basis.map((x) => x.durationMs);
    const total = all.map((x) => x.durationMs);
    const recent = durations.slice(-5);
    const recentAverageMs = mean(recent);
    const avgMs = mean(total);
    const bestMs = total.length ? Math.min(...total) : null;

    let score = n === 0 ? 3.2 : n < 3 ? 2.35 : n < 5 ? 1.75 : 1;
    let reason = n === 0
      ? "Not practiced yet"
      : n < 5 ? "More repetitions needed" : "Regular review";

    if (n >= 5) {
      const early = durations.slice(-6, -3);
      const late = durations.slice(-3);
      if (early.length === 3) {
        const past = mean(early)!;
        const current = mean(late)!;
        // Only raises the score for slowdowns of >=12%; a single delay is not exaggerated.
        const regression = (current - past) / Math.max(past, 1);
        if (regression >= 0.12) {
          score += clamp(regression * 2, 0.25, 1.25);
          reason = "Slowing down in recent attempts";
        }
      }
      const pb = Math.min(...durations);
      if (recentAverageMs !== null && recentAverageMs > pb * 1.3) {
        score += clamp((recentAverageMs / Math.max(pb, 1) - 1.3) * 0.45, 0, 0.65);
        if (reason === "Regular review") reason = "Times are not stable yet";
      }
      const last = basis[basis.length - 1];
      if (last && now > last.createdAt + 7 * 86_400_000) {
        const days = (now - last.createdAt) / 86_400_000;
        score += clamp((days - 7) * 0.02, 0, 0.4);
        if (reason === "Regular review") reason = "Not repeated for a long time";
      }
    }

    // If there is no practice at all in the selected color, raise its priority a little, but do not zero the statistics
    // by ignoring old (colorless) records.
    if (options.crossColor && scoped.length === 0 && all.length > 0) {
      score += 0.6;
      reason = "Not practiced in this Cross color yet";
    }

    return {
      caseId: item.id,
      mode: item.mode,
      totalAttempts: all.length,
      colorAttempts: scoped.length,
      averageMs: avgMs,
      recentAverageMs,
      bestMs,
      score: clamp(score, 0.5, 6),
      reason,
    };
  });
}

/** Weighted selection: a case is not a forced 'next' one, it just has a higher probability. */
export function pickSmartTrainingCase<T extends SmartCase>(
  cases: readonly T[],
  attempts: readonly SmartAttempt[],
  options: SmartPickOptions = {},
): SmartPick<T> | null {
  if (cases.length === 0) return null;
  const insights = analyzeTrainingCases(cases, attempts, options);
  const recent = options.recentCaseIds ?? [];
  const weighted = insights.map((insight) => {
    const index = recent.indexOf(insight.caseId);
    // If there is only one available case, do not prevent repeating it.
    const repetition = cases.length < 2 || index === -1 ? 1 :
      index === 0 ? 0.005 : index === 1 ? 0.12 : index === 2 ? 0.4 : 0.75;
    return Math.max(0.0001, insight.score * repetition);
  });
  const total = weighted.reduce((a, b) => a + b, 0);
  const rand = options.random ?? Math.random;
  const draw = clamp(Number(rand()) || 0, 0, 0.999999999) * total;
  let cumulative = 0;
  for (let i = 0; i < cases.length; i++) {
    cumulative += weighted[i];
    if (draw < cumulative) return { selected: cases[i], insight: insights[i] };
  }
  return { selected: cases[cases.length - 1], insight: insights[insights.length - 1] };
}
