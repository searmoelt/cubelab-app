// Pure helpers for the replay timeline: marker types, marker building, label layout and stage lookup.
import type { CfopAnalysis, SolveRecord } from "@/types/solve";
import { formatDuration } from "@/lib/formatTime";

export interface TimelineMarker {
  id: string;
  label: string;
  fullTitle: string;
  timeMs: number;
  colorClass: string;
  textClass: string;
}

// Layout only: keep marker timestamps unchanged and move labels, not ticks.
export type PlacedTimelineMarker = TimelineMarker & {
  anchorX: number;
  centerX: number;
  width: number;
  row: number;
};

export function layoutTimelineLabels(markers: TimelineMarker[], trackWidth: number, durationMs: number) {
  const gap = 6;
  const padding = 3;
  const available = Math.max(1, trackWidth - padding * 2);
  const rows: PlacedTimelineMarker[][] = [];
  const occupied: number[] = [];

  for (const marker of markers) {
    const width = Math.min(available, Math.max(28, marker.label.length * 7 + 14));
    const anchorX = Math.max(0, Math.min(trackWidth, marker.timeMs / durationMs * trackWidth));
    let row = rows.findIndex((_, i) => occupied[i] + gap + width <= available);
    if (row === -1) {
      row = rows.length;
      rows.push([]);
      occupied.push(0);
    }
    occupied[row] += (rows[row].length ? gap : 0) + width;
    rows[row].push({ ...marker, anchorX, centerX: anchorX, width, row });
  }

  for (const row of rows) {
    // Push overlapping labels right, then fit the row back inside the track.
    let edge = padding - gap;
    for (const marker of row) {
      marker.centerX = Math.max(marker.anchorX, edge + gap + marker.width / 2);
      edge = marker.centerX + marker.width / 2;
    }
    edge = trackWidth - padding + gap;
    for (let i = row.length - 1; i >= 0; i--) {
      const marker = row[i];
      marker.centerX = Math.min(marker.centerX, edge - gap - marker.width / 2);
      edge = marker.centerX - marker.width / 2;
    }
  }

  return { markers: rows.flat(), rowCount: rows.length };
}

/** Pairs shown as "Skip": no separate pairing measurement exists, but the insertion does. */
export function findSkippedPairings(cfop: CfopAnalysis | undefined) {
  return (cfop?.f2lPairs ?? [])
    .map((pair, idx) => ({ pair, number: idx + 1 }))
    .filter(({ pair }) => !pair.isXCross && Boolean(pair.insertion) &&
      (!pair.pairing || pair.pairing.htmCount === 0 || pair.pairing.durationMs <= 0) &&
      !(cfop?.f2lTimeline ?? []).some((ev) => ev.type === "pair" &&
        ev.slotIdx === pair.slotIdx && ev.metric.htmCount > 0 && ev.metric.durationMs > 0));
}

/** Phase end markers on the timeline (Pair and Insert separately), sorted by time. */
export function buildTimelineMarkers(cfop: CfopAnalysis | undefined, totalDurationMs: number): TimelineMarker[] {
  if (!cfop) return [];

  const markers: TimelineMarker[] = [];

  if (cfop.cross && cfop.cross.endMs > 0 && cfop.cross.endMs < totalDurationMs) {
    markers.push({
      id: "cross-end",
      label: cfop.crossType === "Cross" ? "Cross" : cfop.crossType,
      fullTitle: `${cfop.crossType || "Cross"} Finished • ${formatDuration(cfop.cross.endMs)}`,
      timeMs: cfop.cross.endMs,
      colorClass: "bg-emerald-400",
      textClass: "text-emerald-400",
    });
  }

  if (cfop.f2lTimeline && cfop.f2lTimeline.length > 0) {
    let bCount = 0;
    let yCount = 0;
    const slotNumber = new Map((cfop.f2lPairs ?? []).map((pair, idx) => [pair.slotIdx, idx + 1]));
    cfop.f2lTimeline.forEach((ev, idx) => {
      const pNumber = slotNumber.get(ev.slotIdx);
      const endMs = ev.metric.endMs;
      if (endMs <= 0 || endMs >= totalDurationMs || ev.metric.htmCount === 0) return;

      if (ev.type === "pair") {
        bCount++;
        markers.push({
          id: `f2l-pair-${idx}`,
          label: `Pa${pNumber ?? bCount}`,
          fullTitle: `P${pNumber ?? bCount} Pair (${ev.slotId}) finished • ${formatDuration(endMs)}`,
          timeMs: endMs,
          colorClass: "bg-teal-400",
          textClass: "text-teal-400",
        });
      } else {
        yCount++;
        markers.push({
          id: `f2l-ins-${idx}`,
          label: `In${pNumber ?? yCount}`,
          fullTitle: `P${pNumber ?? yCount} Insert (${ev.slotId}) finished • ${formatDuration(endMs)}`,
          timeMs: endMs,
          colorClass: "bg-sky-400",
          textClass: "text-sky-400",
        });
      }
    });
  } else if (cfop.f2lPairs && cfop.f2lPairs.length > 0) {
    cfop.f2lPairs.forEach((pair, idx) => {
      if (pair.isXCross) return;
      const pEnd = pair.pairing?.endMs ?? 0;
      if (pEnd > 0 && pEnd < totalDurationMs && (pair.pairing?.htmCount ?? 0) > 0) {
        markers.push({
          id: `f2l-p-${idx}`,
          label: `B${idx + 1}`,
          fullTitle: `P${idx + 1} Pair finished • ${formatDuration(pEnd)}`,
          timeMs: pEnd,
          colorClass: "bg-teal-400",
          textClass: "text-teal-400",
        });
      }
      const iEnd = pair.insertion?.endMs ?? 0;
      if (iEnd > 0 && iEnd < totalDurationMs && (pair.insertion?.htmCount ?? 0) > 0) {
        markers.push({
          id: `f2l-i-${idx}`,
          label: `Y${idx + 1}`,
          fullTitle: `P${idx + 1} Insert finished • ${formatDuration(iEnd)}`,
          timeMs: iEnd,
          colorClass: "bg-sky-400",
          textClass: "text-sky-400",
        });
      }
    });
  }

  if (cfop.oll && cfop.oll.endMs > 0 && cfop.oll.endMs < totalDurationMs && cfop.oll.htmCount > 0) {
    markers.push({
      id: "oll-end",
      label: "OLL",
      fullTitle: `OLL Finished • ${formatDuration(cfop.oll.endMs)}`,
      timeMs: cfop.oll.endMs,
      colorClass: "bg-purple-400",
      textClass: "text-purple-400",
    });
  }

  if (
    cfop.pll &&
    cfop.auf &&
    cfop.auf.htmCount > 0 &&
    cfop.pll.endMs > 0 &&
    cfop.pll.endMs < totalDurationMs
  ) {
    markers.push({
      id: "pll-end",
      label: "PLL",
      fullTitle: `PLL finished (AUF start) • ${formatDuration(cfop.pll.endMs)}`,
      timeMs: cfop.pll.endMs,
      colorClass: "bg-pink-400",
      textClass: "text-pink-400",
    });
  }

  return markers.sort((a, b) => a.timeMs - b.timeMs);
}

/** Label of the CFOP stage that contains the given time, or null. */
export function getActiveStageLabel(cfop: CfopAnalysis | undefined, scrubTimeMs: number): string | null {
  if (!cfop) return null;

  if (cfop.cross && scrubTimeMs <= cfop.cross.endMs) {
    return cfop.crossType || "Cross";
  }
  if (cfop.f2lTimeline && cfop.f2lTimeline.length > 0) {
    const found = cfop.f2lTimeline.find(
      (ev) => scrubTimeMs >= ev.metric.startMs && scrubTimeMs <= ev.metric.endMs + 5
    );
    if (found) return `F2L • ${found.label}`;
  } else if (cfop.f2lPairs && cfop.f2lPairs.length > 0) {
    for (let i = 0; i < cfop.f2lPairs.length; i++) {
      const p = cfop.f2lPairs[i];
      const startMs = p.pairing?.startMs ?? p.insertion?.startMs;
      const endMs = p.insertion?.endMs ?? p.pairing?.endMs;
      if (
        startMs !== undefined &&
        endMs !== undefined &&
        scrubTimeMs >= startMs &&
        scrubTimeMs <= endMs + 5
      ) {
        return `F2L Pair ${i + 1}`;
      }
    }
  }
  if (cfop.oll && scrubTimeMs >= cfop.oll.startMs && scrubTimeMs <= cfop.oll.endMs + 5) {
    return "OLL";
  }
  if (cfop.pll && scrubTimeMs >= cfop.pll.startMs && scrubTimeMs <= cfop.pll.endMs + 5) {
    return "PLL";
  }
  if (cfop.auf && cfop.auf.htmCount > 0 && scrubTimeMs >= cfop.auf.startMs) {
    return "AUF";
  }
  return null;
}

/** Number of moves performed at or before `timeMs` (1 ms tolerance). */
export function stepAtTime(moves: SolveRecord["moves"], timeMs: number): number {
  let step = 0;
  for (let i = 0; i < moves.length; i++) {
    if (moves[i].timestampMs <= timeMs + 1) step = i + 1;
    else break;
  }
  return step;
}
