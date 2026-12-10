export type SolvePenalty = "none" | "+2" | "DNF";

export interface MoveRecord {
  index: number;
  move: string;
  timestampMs: number;
  deltaMs: number;
  isRotation: boolean;
}

export interface CfopStageMetric {
  durationMs: number;
  htmCount: number;
  startMs: number;
  endMs: number;
}

export interface F2lPairSplit {
  slotIdx: number;
  slotId: string; // e.g. "FR", "BR", "BL", "FL"
  isXCross: boolean;
  pairing: CfopStageMetric | null; // null when no reliable detection exists (unknown)
  insertion: CfopStageMetric | null; // null for X-Cross
  totalDurationMs: number | null; // Sum of this slot's non-overlapping segments
  totalHtmCount: number;
}

export interface F2lTimelineEvent {
  type: "pair" | "insert";
  label: string;
  slotIdx: number;
  slotId: string;
  metric: CfopStageMetric;
}

export interface CfopAnalysis {
  crossColor: string;
  crossType: "Cross" | "X-Cross" | "XX-Cross" | "XXX-Cross" | "XXXX-Cross";
  xcrossSlotsCount: number;
  cross: CfopStageMetric | null;
  f2lTotalMs: number | null; // Directly f2lEndMs - crossEndMs
  f2lTimeline?: F2lTimelineEvent[];
  f2lPairings?: CfopStageMetric[];
  f2lInsertions?: CfopStageMetric[];
  f2lPairs: F2lPairSplit[]; // In chronological completion order, P1-P4
  // Backward compatibility with old records:
  f2lPair1Pairing?: CfopStageMetric | null;
  f2lPair1Insertion?: CfopStageMetric | null;
  f2lPair2?: CfopStageMetric | null;
  f2lPair3?: CfopStageMetric | null;
  f2lPair4?: CfopStageMetric | null;
  oll: CfopStageMetric | null;
  pll: CfopStageMetric | null;
  auf?: CfopStageMetric | null;
}

export interface SolveRecord {
  id: string;
  createdAt: number;
  scramble: string;
  durationMs: number;
  penalty?: SolvePenalty;
  moves: MoveRecord[];
  htmCount: number;
  tps: number;
  maxPauseMs: number;
  pauseCount: number;
  cfop?: CfopAnalysis;
  /** Rule version the cfop analysis was produced with (CFOP_ANALYSIS_VERSION). Missing on old records. */
  cfopVersion?: number;
}