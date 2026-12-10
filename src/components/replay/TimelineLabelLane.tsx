"use client";

import { useMemo } from "react";
import { layoutTimelineLabels, type TimelineMarker } from "./timelineMarkers";

export function TimelineLabelLane({
  markers, trackWidth, durationMs, above = false, onSelect,
}: {
  markers: TimelineMarker[];
  trackWidth: number;
  durationMs: number;
  above?: boolean;
  onSelect: (timeMs: number) => void;
}) {
  const layout = useMemo(() => layoutTimelineLabels(markers, trackWidth, durationMs), [markers, trackWidth, durationMs]);
  if (!layout.rowCount) return null;

  const rowHeight = 24;
  const chipHeight = 19;
  const height = layout.rowCount * rowHeight + 9;
  const labelTop = (row: number) => above ? height - 9 - chipHeight - row * rowHeight : 9 + row * rowHeight;

  return (
    <div className="relative w-full" style={{ height }}>
      <svg aria-hidden="true" className="absolute inset-0 w-full h-full pointer-events-none overflow-visible"
        viewBox={`0 0 ${trackWidth} ${height}`} preserveAspectRatio="none">
        {layout.markers.map((mk) => {
          const startY = above ? height + 3 : -3;
          const elbowY = above ? height - 4 : 4;
          const endY = labelTop(mk.row) + (above ? chipHeight : 0);
          return (
            <path key={mk.id} d={`M ${mk.anchorX} ${startY} V ${elbowY} L ${mk.centerX} ${endY}`}
              className={mk.textClass} stroke="currentColor" strokeWidth="1" opacity="0.55" fill="none" vectorEffect="non-scaling-stroke" />
          );
        })}
      </svg>
      {layout.markers.map((mk) => (
        <button key={mk.id} type="button" title={mk.fullTitle} aria-label={mk.fullTitle}
          onClick={() => onSelect(mk.timeMs)}
          style={{ left: `${mk.centerX / trackWidth * 100}%`, top: labelTop(mk.row), width: mk.width, height: chipHeight }}
          className={`absolute -translate-x-1/2 flex items-center justify-center rounded border border-zinc-700 bg-zinc-900 text-[10px] font-mono font-semibold leading-none whitespace-nowrap hover:bg-zinc-800 hover:z-30 focus-visible:outline focus-visible:outline-2 focus-visible:outline-current transition-colors cursor-pointer ${mk.textClass}`}>
          {mk.label}
        </button>
      ))}
    </div>
  );
}
