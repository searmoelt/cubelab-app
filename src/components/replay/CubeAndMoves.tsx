"use client";

import type { RefObject } from "react";
import { AlertTriangle } from "lucide-react";
import type { SolveRecord } from "@/types/solve";
import { formatDuration } from "@/lib/formatTime";

/** 3D cube viewport (the TwistyPlayer is mounted into `containerRef`) and the clickable move flow. */
export function CubeAndMoves({ solve, containerRef, currentStep, onSelectStep }: {
  solve: SolveRecord;
  containerRef: RefObject<HTMLDivElement | null>;
  currentStep: number;
  onSelectStep: (step: number) => void;
}) {
  const totalSteps = solve.moves.length;
  const activeMove = currentStep > 0 ? solve.moves[currentStep - 1] : null;
  return (
    <div className="grid grid-cols-1 md:grid-cols-2 gap-6 items-center">
      <div className="bg-zinc-950/90 border border-zinc-800/80 rounded-xl h-[300px] flex flex-col items-center justify-center p-2 relative">
        <div ref={containerRef} className="w-full flex-1 min-h-0 mb-11" />
        <div className="absolute bottom-3 left-3 right-3 flex items-center justify-between text-xs font-mono bg-zinc-900/90 px-3 py-1.5 rounded-lg border border-zinc-800">
          <span className="text-zinc-400">
            Step: {currentStep} / {totalSteps}
          </span>
          {activeMove ? (
            <span
              className={
                activeMove.deltaMs >= 500 ? "text-amber-400 font-bold" : "text-emerald-400"
              }
            >
              Move: {activeMove.move} ({Math.round(activeMove.deltaMs)}ms)
            </span>
          ) : (
            <span className="text-zinc-400">Start</span>
          )}
        </div>
      </div>

      <div className="space-y-3">
        <div className="flex items-center justify-between text-xs text-zinc-400">
          <span>Move Flow (click to jump to that moment)</span>
          <span className="flex items-center gap-1 text-amber-400">
            <AlertTriangle className="w-3.5 h-3.5" />
            Yellow: 500ms+ Pause ({solve.pauseCount})
          </span>
        </div>

        <div className="bg-zinc-950 border border-zinc-800 rounded-xl p-3 h-[240px] overflow-y-auto flex flex-wrap content-start gap-1.5 font-mono text-xs">
          {solve.moves.map((m, idx) => {
            const stepNum = idx + 1;
            const isCurrent = stepNum === currentStep;
            const isPause = idx > 0 && m.deltaMs >= 500;

            return (
              <button
                key={m.index}
                onClick={() => onSelectStep(stepNum)}
                title={`Time: ${formatDuration(m.timestampMs)} | Wait: ${Math.round(
                  m.deltaMs
                )}ms`}
                className={`px-2 py-1 rounded border transition cursor-pointer ${
                  isCurrent
                    ? "bg-emerald-500 text-zinc-950 border-emerald-400 font-bold"
                    : isPause
                    ? "bg-amber-500/20 text-amber-300 border-amber-500/40 hover:bg-amber-500/30"
                    : m.isRotation
                    ? "bg-zinc-900/50 text-zinc-400 border-zinc-800/60 hover:text-zinc-300"
                    : "bg-zinc-900 text-zinc-200 border-zinc-800 hover:bg-zinc-800"
                }`}
              >
                {m.move}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}
