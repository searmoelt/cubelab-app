"use client";

import type { RefObject } from "react";
import type { SolveRecord } from "@/types/solve";
import { TimelineLabelLane } from "./TimelineLabelLane";
import type { TimelineMarker, findSkippedPairings } from "./timelineMarkers";
import { formatDuration } from "@/lib/formatTime";

/** Time scrubber with phase markers, pause ticks and label lanes. */
export function TimelineScrubber({
  solve, scrubTimeMs, totalDurationMs, activeStageLabel, timelineTrackRef, timelineWidth,
  timelineMarkers, pairingMarkers, lowerMarkers, skippedPairings, onScrub,
}: {
  solve: SolveRecord;
  scrubTimeMs: number;
  totalDurationMs: number;
  activeStageLabel: string | null;
  timelineTrackRef: RefObject<HTMLDivElement | null>;
  timelineWidth: number;
  timelineMarkers: TimelineMarker[];
  pairingMarkers: TimelineMarker[];
  lowerMarkers: TimelineMarker[];
  skippedPairings: ReturnType<typeof findSkippedPairings>;
  onScrub: (targetMs: number) => void;
}) {
  const progressPercent = Math.min(100, Math.max(0, (scrubTimeMs / totalDurationMs) * 100));
  return (
    <div className="space-y-1.5 pt-1">
      <div className="flex items-center justify-between text-xs font-mono text-zinc-400">
        <span className="text-emerald-400 font-semibold">
          {formatDuration(scrubTimeMs)}
        </span>
        {activeStageLabel && (
          <span className="text-[11px] px-2 py-0.5 rounded bg-zinc-800/80 text-zinc-200 border border-zinc-700/70">
            {activeStageLabel}
          </span>
        )}
        <span>{formatDuration(totalDurationMs)}</span>
      </div>

      <div ref={timelineTrackRef} className="relative w-full">
        <TimelineLabelLane markers={pairingMarkers} trackWidth={timelineWidth} durationMs={totalDurationMs} above onSelect={onScrub} />
        <div className="relative w-full h-5 flex items-center group">
          <div className="w-full h-1.5 bg-zinc-800 rounded-full overflow-hidden relative pointer-events-none">
            <div
              style={{ width: `${progressPercent}%` }}
              className="h-full bg-emerald-500 transition-[width] duration-75"
            />
          </div>

          <div className="absolute inset-x-0 h-1.5 pointer-events-none">
            {solve.moves.map((m, idx) => {
              if (idx === 0 || m.deltaMs < 500) return null;
              const posPct = Math.min(100, Math.max(0, (m.timestampMs / totalDurationMs) * 100));
              return (
                <span
                  key={m.index}
                  style={{ left: `${posPct}%` }}
                  className="absolute top-0 bottom-0 w-1 bg-amber-400/90 -translate-x-1/2"
                />
              );
            })}
          </div>

          <div className="absolute inset-x-0 h-3.5 pointer-events-none">
            {timelineMarkers.map((mk) => {
              const posPct = Math.min(100, Math.max(0, (mk.timeMs / totalDurationMs) * 100));
              return (
                <span
                  key={mk.id}
                  style={{ left: `${posPct}%` }}
                  className={`absolute w-0.5 ${/^B\d+$/.test(mk.label) ? "top-0 h-1/2" : /^Y\d+$/.test(mk.label) ? "bottom-0 h-1/2" : "top-0 bottom-0"} ${mk.colorClass} -translate-x-1/2 rounded-full opacity-90`}
                />
              );
            })}
          </div>

          <input
            type="range"
            min={0}
            max={totalDurationMs}
            step={10}
            value={scrubTimeMs}
            onChange={(e) => onScrub(Number(e.target.value))}
            aria-label="Solve timeline"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer z-10"
          />

          <div
            style={{ left: `${progressPercent}%` }}
            className="w-3.5 h-3.5 rounded-full bg-emerald-400 border-2 border-zinc-950 shadow-md absolute -translate-x-1/2 pointer-events-none group-hover:scale-125 transition-transform z-20"
          />
        </div>
        <TimelineLabelLane markers={lowerMarkers} trackWidth={timelineWidth} durationMs={totalDurationMs} onSelect={onScrub} />
      </div>
      {(pairingMarkers.length > 0 || lowerMarkers.some((mk) => /^Y\d+$/.test(mk.label))) && (
        <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-[10px] text-zinc-400">
          <span><span className="font-mono font-semibold text-teal-400">Pa</span> — Pair</span>
          <span><span className="font-mono font-semibold text-sky-400">In</span> — Insert</span>
        </div>
      )}
      {skippedPairings.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2 text-[10px] font-mono">
          {skippedPairings.map(({ pair, number }) => (
            <span key={pair.slotIdx} title="No separate pairing time was recorded; the In marker is kept."
              className="rounded border border-emerald-500/25 bg-emerald-500/10 px-2 py-1 text-emerald-300">
              Pa{number} ({pair.slotId}) · Skip
            </span>
          ))}
        </div>
      )}
    </div>
  );
}
