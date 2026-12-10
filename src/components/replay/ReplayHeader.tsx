"use client";

import { X } from "lucide-react";
import type { SolveRecord } from "@/types/solve";
import { CopyButton, ShareLinkButton } from "./CopyButtons";
import { formatDuration } from "@/lib/formatTime";

export function ReplayHeader({ solve, onClose }: { solve: SolveRecord; onClose: () => void }) {
  return (
    <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
      <div>
        <h3 className="text-lg font-bold text-white flex items-center gap-3">
          <span>Solve Replay</span>
          <span className="font-mono text-emerald-400">
            {formatDuration(solve.durationMs)}
          </span>
        </h3>
        <p className="font-mono text-xs text-zinc-400 mt-1">{solve.scramble}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <ShareLinkButton solve={solve} />
          <CopyButton label="Copy scramble" getText={() => solve.scramble} />
          <CopyButton
            label="Copy moves"
            title="All moves pressed in the solve, including rotations (x, y, z)"
            getText={() => solve.moves.map((m) => m.move).join(" ")}
          />
          <CopyButton
            label="Copy JSON"
            title="Scramble and timestamped moves; use when reporting a bug"
            getText={() =>
              JSON.stringify({
                scramble: solve.scramble,
                durationMs: solve.durationMs,
                penalty: solve.penalty ?? "none",
                moves: solve.moves,
              })
            }
          />
        </div>
      </div>
      <button
        onClick={onClose}
        aria-label="Close"
        className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-300 cursor-pointer"
      >
        <X className="w-5 h-5" />
      </button>
    </div>
  );
}
