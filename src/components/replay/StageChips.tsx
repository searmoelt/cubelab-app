"use client";

import type { CfopStageMetric } from "@/types/solve";
import { formatDuration } from "@/lib/formatTime";

export function StageChip({
  label,
  metric,
  highlight = false,
  isActive = false,
  isInsertion = false,
  onSelect,
}: {
  label: string;
  metric: CfopStageMetric | null;
  highlight?: boolean;
  isActive?: boolean;
  isInsertion?: boolean;
  onSelect?: () => void;
}) {
  if (!metric) return null;
  const isSkip = metric.durationMs <= 0 || metric.htmCount === 0;

  return (
    <button
      type="button"
      onClick={onSelect}
      title={`Jump to the start of this phase • End: ${formatDuration(metric.endMs)}`}
      className={`text-left px-2.5 py-1.5 rounded-lg border font-mono text-xs transition cursor-pointer ${
        isActive
          ? "bg-emerald-500/25 border-emerald-400 ring-1 ring-emerald-400/50 text-white"
          : highlight
          ? "bg-emerald-500/15 border-emerald-500/40 hover:border-emerald-400 text-emerald-200"
          : "bg-zinc-950 border-zinc-800 hover:border-zinc-600 text-zinc-200"
      }`}
    >
      <div className="text-[10px] text-zinc-400">{label}</div>
      <div className="font-bold">
        {isSkip ? (
          isInsertion ? (
            <span className="text-emerald-400" title="This insertion was completed on the same move as another slot; no separate move was spent.">Same move</span>
          ) : (
            <span className="text-emerald-400">Skip</span>
          )
        ) : (
          <>
            {formatDuration(metric.durationMs)}{" "}
            <span className="text-zinc-400 font-normal">({metric.htmCount}h)</span>
          </>
        )}
      </div>
      <div className="text-[10px] text-zinc-400 font-normal">
        ({formatDuration(metric.endMs)})
      </div>
    </button>
  );
}

export function PairingSkipChip({ label }: { label: string }) {
  return (
    <div title="No separate pairing time was recorded; the insertion time is kept."
      className="text-left px-2.5 py-1.5 rounded-lg border border-zinc-800 bg-zinc-950 font-mono text-xs">
      <div className="text-[10px] text-zinc-400">{label}</div>
      <div className="font-bold text-emerald-400">Skip</div>
      <div className="text-[10px] text-zinc-400">—</div>
    </div>
  );
}
