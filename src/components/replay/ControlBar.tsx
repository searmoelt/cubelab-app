"use client";

import { Pause, Play, SkipBack, SkipForward, ChevronLeft, ChevronRight } from "lucide-react";

/** Transport controls (start / previous / play / next / end) and playback speed. */
export function ControlBar({
  isPlaying, playbackSpeed, onStart, onPrevious, onTogglePlay, onNext, onEnd, onSpeedChange,
}: {
  isPlaying: boolean;
  playbackSpeed: number;
  onStart: () => void;
  onPrevious: () => void;
  onTogglePlay: () => void;
  onNext: () => void;
  onEnd: () => void;
  onSpeedChange: (speed: number) => void;
}) {
  return (
    <div className="flex flex-wrap items-center justify-between gap-4 border-t border-zinc-800 pt-4">
      <div className="flex items-center gap-2">
        <button
          onClick={onStart}
          title="To start"
          className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
        >
          <SkipBack className="w-4 h-4" />
        </button>
        <button
          onClick={onPrevious}
          title="Previous move"
          className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
        >
          <ChevronLeft className="w-4 h-4" />
        </button>
        <button
          onClick={onTogglePlay}
          className="flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-semibold text-sm cursor-pointer"
        >
          {isPlaying ? <Pause className="w-4 h-4" /> : <Play className="w-4 h-4" />}
          <span>{isPlaying ? "Pause" : "Play"}</span>
        </button>
        <button
          onClick={onNext}
          title="Next move"
          className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
        >
          <ChevronRight className="w-4 h-4" />
        </button>
        <button
          onClick={onEnd}
          title="To end"
          className="p-2 rounded-lg bg-zinc-800 hover:bg-zinc-700 text-zinc-200 cursor-pointer"
        >
          <SkipForward className="w-4 h-4" />
        </button>
      </div>

      <div className="flex items-center gap-1.5 text-xs font-mono">
        <span className="text-zinc-400 mr-1">Speed:</span>
        {[0.5, 1, 1.5].map((spd) => (
          <button
            key={spd}
            onClick={() => onSpeedChange(spd)}
            className={`px-2.5 py-1 rounded-md border cursor-pointer ${
              playbackSpeed === spd
                ? "bg-zinc-700 text-white border-zinc-600"
                : "bg-zinc-900 text-zinc-400 border-zinc-800 hover:text-zinc-200"
            }`}
          >
            {spd}x
          </button>
        ))}
      </div>
    </div>
  );
}
