/**
 * Personal OLL/PLL coach: pure, deterministic, read-only analysis.
 *
 * This module NEVER identifies cases from move strings. It consumes already
 * recognized cases and compares them with the Trainer's per-case attempts.
 * The comparisons are descriptive, not a diagnosis of recognition ability.
 */
import type { LastLayerSolveResult, LastLayerCaseResult } from "@/lib/lastLayerRecognition";
import type { TrainerAttempt, TrainerCase, TrainerMode } from "@/lib/ollPllTrainer";
import { formatDuration } from "@/lib/formatTime";

export type CoachFindingKind =
  | "unusual_moves"
  | "slow_execution"
  | "long_transition"
  | "not_practiced";
export type CoachEvidenceLevel = "single" | "limited" | "repeated";

export interface PersonalCoachFinding {
  id: string;
  mode: TrainerMode;
  caseId: string;
  caseName: string;
  kind: CoachFindingKind;
  evidence: CoachEvidenceLevel;
  priority: number;
  title: string;
  description: string;
  suggestion: string;
  /** IDs of normal solves supporting this observation (up to 6). */
  exampleSolveIds: string[];
}

export interface PersonalCaseSummary {
  mode: TrainerMode;
  caseId: string;
  caseName: string;
  normalCount: number;
  trainerCount: number;
  referenceHtm: number | null;
  normalMedianPhaseMs: number | null;
  normalMedianMoveSpanMs: number | null;
  normalMedianHtm: number | null;
  normalMedianFirstMoveDelayMs: number | null;
  trainerMedianMs: number | null;
  trainerMedianHtm: number | null;
  unusuallyLongMoveSolves: number;
}

export interface PersonalCoachReport {
  analyzedSolves: number;
  recognizedOll: number;
  recognizedPll: number;
  skippedOll: number;
  skippedPll: number;
  trainerAttempts: number;
  caseSummaries: PersonalCaseSummary[];
  findings: PersonalCoachFinding[];
  /** 1–3 actionable suggestions; may be empty when evidence is weak. */
  topFindings: PersonalCoachFinding[];
}

type CaseMeasurement = { solveId: string; phaseMs: number; moveSpanMs: number | null; htm: number; firstMoveDelayMs: number | null };
type CaseBucket = { item: TrainerCase; normal: CaseMeasurement[]; trainer: TrainerAttempt[] };

function median(input: readonly number[]): number | null {
  if (!input.length) return null;
  const sorted = [...input].sort((a, b) => a - b);
  const i = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[i] : (sorted[i - 1] + sorted[i]) / 2;
}

function medianWhere(input: readonly (number | null)[]): number | null {
  return median(input.filter((v): v is number => v !== null && Number.isFinite(v)));
}

/** HTM-like count for the catalog's simple space-separated algorithms. */
export function referenceAlgorithmHtm(algorithm: string): number | null {
  const tokens = algorithm.trim().split(/\s+/).filter(Boolean);
  if (!tokens.length) return null;
  // Refuse to guess when notation includes grouped/compound constructs.
  if (tokens.some((token) => !/^(?:[URFDLBMESurfdlbmesxyzXYZ])(?:2|')?$/.test(token))) return null;
  return tokens.filter((token) => !/^[xyzXYZ]/.test(token)).length;
}

function validNormal(stage: LastLayerCaseResult): stage is LastLayerCaseResult & {
  caseId: string; phaseDurationMs: number; htm: number;
} {
  return stage.status === "matched" && typeof stage.caseId === "string" &&
    stage.phaseDurationMs !== null && Number.isFinite(stage.phaseDurationMs) && stage.phaseDurationMs > 0 && stage.phaseDurationMs <= 180_000 &&
    stage.htm !== null && Number.isInteger(stage.htm) && stage.htm >= 1 && stage.htm <= 150;
}

function validTrainer(a: TrainerAttempt): boolean {
  return Number.isFinite(a.createdAt) && Number.isFinite(a.durationMs) &&
    a.durationMs >= 100 && a.durationMs <= 180_000 && Number.isInteger(a.htm) && a.htm >= 1 && a.htm <= 150;
}

function normMs(value: number | null): number | null {
  return value !== null && Number.isFinite(value) && value >= 0 && value <= 180_000 ? value : null;
}

function fmtMs(ms: number): string { return formatDuration(ms); }

export function analyzePersonalCoach(
  solves: readonly LastLayerSolveResult[],
  attempts: readonly TrainerAttempt[],
  cases: readonly TrainerCase[],
): PersonalCoachReport {
  const known = new Map<string, CaseBucket>();
  for (const item of cases) {
    const key = `${item.mode}:${item.id}`;
    if (!known.has(key)) known.set(key, { item, normal: [], trainer: [] });
  }
  let recognizedOll = 0;
  let recognizedPll = 0;
  let skippedOll = 0;
  let skippedPll = 0;

  for (const solve of solves) {
    for (const mode of ["OLL", "PLL"] as const) {
      const stage = mode === "OLL" ? solve.oll : solve.pll;
      if (stage.status === "skip") {
        if (mode === "OLL") skippedOll++;
        else skippedPll++;
      }
      if (!validNormal(stage)) continue;
      if (mode === "OLL") recognizedOll++;
      else recognizedPll++;
      const bucket = known.get(`${mode}:${stage.caseId}`);
      if (!bucket) continue; // An outdated case catalog is not interpreted as evidence.
      bucket.normal.push({
        solveId: solve.solveId,
        phaseMs: stage.phaseDurationMs,
        moveSpanMs: normMs(stage.movementSpanMs),
        htm: stage.htm,
        firstMoveDelayMs: normMs(stage.firstMoveDelayMs),
      });
    }
  }
  let validAttempts = 0;
  for (const attempt of attempts) {
    if (!validTrainer(attempt)) continue;
    const bucket = known.get(`${attempt.mode}:${attempt.caseId}`);
    if (!bucket) continue;
    bucket.trainer.push(attempt);
    validAttempts++;
  }

  const caseSummaries: PersonalCaseSummary[] = [];
  const findings: PersonalCoachFinding[] = [];
  const add = (
    bucket: CaseBucket, kind: CoachFindingKind, evidence: CoachEvidenceLevel,
    priority: number, title: string, description: string, suggestion: string,
    exampleSolveIds: string[] = [],
  ) => {
    findings.push({
      id: `${kind}:${bucket.item.mode}:${bucket.item.id}`,
      mode: bucket.item.mode, caseId: bucket.item.id,
      caseName: bucket.item.name, kind, evidence, priority,
      title, description, suggestion, exampleSolveIds: exampleSolveIds.slice(0, 6),
    });
  };

  for (const bucket of known.values()) {
    const { item, normal, trainer } = bucket;
    if (!normal.length) continue;
    const referenceHtm = referenceAlgorithmHtm(item.algorithm);
    const normalMedianPhaseMs = median(normal.map((x) => x.phaseMs));
    const normalMedianMoveSpanMs = medianWhere(normal.map((x) => x.moveSpanMs));
    const normalMedianHtm = median(normal.map((x) => x.htm));
    const normalMedianFirstMoveDelayMs = medianWhere(normal.map((x) => x.firstMoveDelayMs));
    const trainerMedianMs = median(trainer.map((x) => x.durationMs));
    const trainerMedianHtm = median(trainer.map((x) => x.htm));

    // Longer than the catalog example is not a proof of inefficiency: 2-look,
    // corrections, alternative algorithms and phase boundaries all contribute.
    const moveOutliers = referenceHtm === null ? [] : normal.filter((x) =>
      x.htm >= referenceHtm + 8 && x.htm >= referenceHtm * 1.8,
    );
    caseSummaries.push({
      mode: item.mode, caseId: item.id, caseName: item.name,
      normalCount: normal.length, trainerCount: trainer.length,
      referenceHtm, normalMedianPhaseMs, normalMedianMoveSpanMs,
      normalMedianHtm, normalMedianFirstMoveDelayMs, trainerMedianMs,
      trainerMedianHtm, unusuallyLongMoveSolves: moveOutliers.length,
    });

    if (moveOutliers.length) {
      const repeated = moveOutliers.length >= 2 && moveOutliers.length >= normal.length * 0.5;
      const mostExtreme = [...moveOutliers].sort((a, b) => b.htm - a.htm)[0];
      add(bucket, "unusual_moves", repeated ? "repeated" : "single",
        repeated ? 90 : 68,
        `${item.name}: ${repeated ? "recurring" : "single"} high move count`,
        `${mostExtreme.htm} HTM recorded; the sample algorithm in the catalog is ${referenceHtm} HTM. There is a clear difference in ${moveOutliers.length}/${normal.length} normal solves. This alone does not prove you mixed up the algorithm.`,
        "Check this solve's replay. If needed, repeat the same case a few times in the Trainer.",
        moveOutliers.map((x) => x.solveId));
    }

    // Trainer timing excludes the first response; normal movement span also
    // excludes that response. Still not identical measurement conditions.
    const moveSpans = normal.map((x) => x.moveSpanMs).filter((x): x is number => x !== null);
    if (normal.length >= 2 && moveSpans.length >= 2 && trainer.length >= 3 &&
      normalMedianMoveSpanMs !== null && trainerMedianMs !== null &&
      normalMedianMoveSpanMs > trainerMedianMs * 1.55 &&
      normalMedianMoveSpanMs - trainerMedianMs >= 450) {
      add(bucket, "slow_execution", normal.length >= 3 ? "repeated" : "limited", 78,
        `${item.name}: execution is longer in real solves`,
        `Median move span in normal solves is ${fmtMs(normalMedianMoveSpanMs)} (${moveSpans.length} solves), Trainer median is ${fmtMs(trainerMedianMs)} (${trainer.length} attempts). The cause of the difference cannot be determined with certainty.`,
        "Compare real solve replays with your Trainer attempts; review AUF, corrections and algorithm differences.",
        normal.map((x) => x.solveId));
    }

    const delays = normal.map((x) => x.firstMoveDelayMs).filter((x): x is number => x !== null);
    if (normal.length >= 3 && delays.length >= 3 &&
      normalMedianFirstMoveDelayMs !== null && normalMedianFirstMoveDelayMs >= 800) {
      add(bucket, "long_transition", "repeated", 55,
        `${item.name}: long transition before the first move`,
        `Over ${delays.length} solves the median transition to the first move is ${fmtMs(normalMedianFirstMoveDelayMs)}. This value is not pure algorithm recognition time.`,
        "You can work on case recognition and the AUF decision with separate drills.", normal.map((x) => x.solveId));
    }

    if (normal.length >= 2 && trainer.length === 0) {
      add(bucket, "not_practiced", "limited", 36,
        `${item.name}: appears in normal solves, missing in the Trainer`,
        `Encountered in ${normal.length} normal solves; there is no recorded Trainer attempt for this case.`,
        "Practice this case in the Trainer to build a baseline average.", normal.map((x) => x.solveId));
    }
  }

  caseSummaries.sort((a, b) => b.normalCount - a.normalCount || a.caseName.localeCompare(b.caseName));
  findings.sort((a, b) => b.priority - a.priority || a.caseName.localeCompare(b.caseName));
  // Prefer different cases in the top three; no fake advice when data is insufficient.
  const topFindings: PersonalCoachFinding[] = [];
  const usedCases = new Set<string>();
  for (const finding of findings) {
    const key = `${finding.mode}:${finding.caseId}`;
    if (usedCases.has(key)) continue;
    usedCases.add(key);
    topFindings.push(finding);
    if (topFindings.length >= 3) break;
  }
  return {
    analyzedSolves: solves.length, recognizedOll, recognizedPll,
    skippedOll, skippedPll, trainerAttempts: validAttempts,
    caseSummaries, findings, topFindings,
  };
}
