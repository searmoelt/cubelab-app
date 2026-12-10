"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { TwistyPlayer } from "cubing/twisty";
import { startHintRefresh } from "@/lib/cubeAppearance";
import type { CfopAnalysis, CfopStageMetric } from "@/types/solve";
import { PhaseCards } from "@/components/replay/PhaseCards";
import { TimelineLabelLane } from "@/components/replay/TimelineLabelLane";
import { buildTimelineMarkers, findSkippedPairings, getActiveStageLabel } from "@/components/replay/timelineMarkers";
import { stepAtTime, validReplayTimeline, type ReplayTimeline } from "@/lib/battleLive";
import { Pause, Play, RotateCcw } from "lucide-react";
import { formatDuration } from "@/lib/formatTime";

type SyncPlayer = {
  id: string;
  name: string;
  finishedMs: number | null;
  dnf: boolean;
  replay?: { moves: string[]; timestampsMs: number[] | null } | null;
};
type SyncRoom = { code: string; round: number; scramble: string; players: SyncPlayer[] };

const SPEEDS = [0.5, 1, 2] as const;
/** If more moves than this advance in one frame, it jumps straight to that moment instead of animating. */
const MAX_ANIMATED_STEP = 4;

const secs = (ms: number) => formatDuration(Math.max(0, ms));

interface Side {
  id: string;
  name: string;
  isSelf: boolean;
  finishedMs: number | null;
  timeline: ReplayTimeline;
}

type AnalysisMap = Record<string, CfopAnalysis | null>;

function SyncPlayerView({ scramble, sides, durationMs, analysis }: { scramble: string; sides: Side[]; durationMs: number; analysis?: AnalysisMap }) {
  const containerRefs = useRef<Array<HTMLDivElement | null>>([]);
  const playersRef = useRef<TwistyPlayer[]>([]);
  const appliedRef = useRef<number[]>(sides.map(() => 0));
  const hintCleanupsRef = useRef<Array<() => void>>([]);
  // The parent re-renders often; the loop and scrubbing depend on this ref, not on the `sides` object identity.
  const sidesRef = useRef(sides);
  useEffect(() => { sidesRef.current = sides; });
  const tRef = useRef(0);
  const frameRef = useRef<number | null>(null);
  const lastFrameRef = useRef(0);

  const trackRef = useRef<HTMLDivElement | null>(null);
  const [trackWidth, setTrackWidth] = useState(600);
  useEffect(() => {
    const el = trackRef.current;
    if (!el) return;
    const measure = () => setTrackWidth(Math.max(200, el.clientWidth));
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const [timeMs, setTimeMs] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);

  // Create the two cubes (rebuild if the scramble changes).
  useEffect(() => {
    const players: TwistyPlayer[] = [];
    sides.forEach((_, i) => {
      const el = containerRefs.current[i];
      if (!el) return;
      const player = new TwistyPlayer({
        puzzle: "3x3x3", visualization: "3D", controlPanel: "none", background: "none",
        hintFacelets: "floating", cameraLongitude: 0, cameraLatitude: 36, cameraDistance: 4.7,
        tempoScale: 3.2, experimentalSetupAlg: scramble, alg: "",
      });
      player.style.width = "100%";
      player.style.height = "100%";
      el.innerHTML = "";
      el.appendChild(player);
      players[i] = player;
    });
    // Register the players before starting the hint refresh: its first check asks "is this still the current player?"
    // and would otherwise fail, leaving the raw floating hints until the user touches the slider.
    playersRef.current = players;
    players.forEach((player, i) => {
      hintCleanupsRef.current[i] = startHintRefresh(player, () => playersRef.current[i] === player);
    });
    appliedRef.current = sides.map(() => 0);
    return () => {
      hintCleanupsRef.current.forEach((cleanup) => cleanup());
      hintCleanupsRef.current = [];
      players.forEach((p) => p.remove());
      playersRef.current = [];
    };
    // sides only comes from immutable (keyed) solves; rebuilding when the scramble changes is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scramble]);

  useEffect(() => {
    playersRef.current.forEach((p) => { if (p) p.tempoScale = Math.max(2.4, 3.2 * speed); });
  }, [speed]);

  /** Brings both cubes directly to the state at time t (scrubbing / rewinding). */
  const seek = useCallback((t: number) => {
    const clamped = Math.max(0, Math.min(t, durationMs));
    tRef.current = clamped;
    sidesRef.current.forEach((side, i) => {
      const player = playersRef.current[i];
      if (!player) return;
      const idx = stepAtTime(side.timeline.times, clamped);
      player.experimentalSetupAlg = scramble;
      player.alg = side.timeline.moves.slice(0, idx).join(" ");
      player.jumpToEnd();
      appliedRef.current[i] = idx;
      hintCleanupsRef.current[i]?.();
      hintCleanupsRef.current[i] = startHintRefresh(player, () => playersRef.current[i] === player);
    });
    setTimeMs(clamped);
  }, [scramble, durationMs]);

  // Playback loop: advances in real time, each cube plays its own moves according to the timestamp.
  useEffect(() => {
    if (!playing) return;
    lastFrameRef.current = performance.now();
    const loop = (now: number) => {
      const dt = now - lastFrameRef.current;
      lastFrameRef.current = now;
      const t = Math.min(durationMs, tRef.current + dt * speed);
      tRef.current = t;
      sidesRef.current.forEach((side, i) => {
        const player = playersRef.current[i];
        if (!player) return;
        const idx = stepAtTime(side.timeline.times, t);
        const applied = appliedRef.current[i];
        if (idx <= applied) return;
        if (idx - applied <= MAX_ANIMATED_STEP) {
          for (let k = applied; k < idx; k++) player.experimentalAddMove(side.timeline.moves[k]);
        } else {
          player.experimentalSetupAlg = scramble;
          player.alg = side.timeline.moves.slice(0, idx).join(" ");
          player.jumpToEnd();
        }
        appliedRef.current[i] = idx;
      });
      setTimeMs(t);
      if (t >= durationMs) {
        setPlaying(false);
        return;
      }
      frameRef.current = requestAnimationFrame(loop);
    };
    frameRef.current = requestAnimationFrame(loop);
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
    };
  }, [playing, speed, scramble, durationMs]);

  /** Jumps the shared clock to the start of a phase of one player. */
  const jumpToStage = (metric: CfopStageMetric | null) => {
    if (!metric) return;
    setPlaying(false);
    seek(Math.max(0, metric.startMs));
  };
  const isActiveFor = (metric: CfopStageMetric | null | undefined) =>
    !!metric && timeMs >= metric.startMs && timeMs <= metric.endMs + 5;
  const selfIdx = Math.max(0, sides.findIndex((s) => s.isSelf));
  const markers = sides.map((s) => buildTimelineMarkers(analysis?.[s.id] ?? undefined, durationMs));

  const togglePlay = () => {
    if (playing) { setPlaying(false); return; }
    if (tRef.current >= durationMs) seek(0);
    setPlaying(true);
  };

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        {sides.map((side, i) => {
          const step = stepAtTime(side.timeline.times, timeMs);
          const done = side.finishedMs !== null && timeMs >= side.finishedMs;
          return (
            <div key={side.id} className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-sm font-semibold">{side.name}{side.isSelf ? " (You)" : ""}</span>
                {done ? (
                  <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] text-emerald-300">
                    ✓ {secs(side.finishedMs!)}
                  </span>
                ) : (
                  <span className="font-mono text-[11px] text-zinc-400">{secs(timeMs)}</span>
                )}
              </div>
              {(() => {
                const label = done ? null : getActiveStageLabel(analysis?.[side.id] ?? undefined, timeMs);
                return (
                  <div className="mt-1 h-5">
                    {label && (
                      <span className="rounded border border-zinc-700/70 bg-zinc-800/80 px-2 py-0.5 text-[11px] text-zinc-200">{label}</span>
                    )}
                  </div>
                );
              })()}
              <div
                ref={(el) => { containerRefs.current[i] = el; }}
                className="mt-1 h-[210px] w-full sm:h-[250px]"
                role="img"
                aria-label={`${side.name}'s cube`}
              />
              <p className="text-center text-xs text-zinc-400">
                Moves: <span className="font-mono tabular-nums text-zinc-200">{side.timeline.htmAt[step]}</span>
                <span className="text-zinc-600"> / {side.timeline.htmAt[side.timeline.htmAt.length - 1]}</span>
              </p>
              {analysis?.[side.id] && (
                <div className="mt-3">
                  <PhaseCards
                    cfop={analysis[side.id] ?? undefined}
                    skippedPairings={findSkippedPairings(analysis[side.id] ?? undefined)}
                    isStageActive={isActiveFor}
                    jumpToStage={jumpToStage}
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      <div className="space-y-2">
        <div className="relative w-full" ref={trackRef}>
          {markers[selfIdx]?.length > 0 && (
            <TimelineLabelLane markers={markers[selfIdx]} trackWidth={trackWidth} durationMs={durationMs} above onSelect={(ms) => { setPlaying(false); seek(ms); }} />
          )}
          <div className="group relative flex h-5 w-full items-center">
            <div className="pointer-events-none relative h-1.5 w-full overflow-hidden rounded-full bg-zinc-800">
              <div className="h-full bg-emerald-500" style={{ width: `${Math.min(100, (timeMs / durationMs) * 100)}%` }} />
            </div>
            {/* Phase ticks: yours on the upper half of the line, the opponent's on the lower half; finish times span the full height. */}
            <div className="pointer-events-none absolute inset-x-0 h-3.5">
              {markers.map((list, i) => list.map((mk) => (
                <span
                  key={`${i}-${mk.id}`}
                  style={{ left: `${Math.min(100, Math.max(0, (mk.timeMs / durationMs) * 100))}%` }}
                  className={`absolute w-0.5 -translate-x-1/2 rounded-full opacity-90 ${i === selfIdx ? "top-0 h-1/2" : "bottom-0 h-1/2"} ${mk.colorClass}`}
                />
              )))}
              {sides.map((side) => side.finishedMs !== null && (
                <span
                  key={`fin-${side.id}`}
                  title={`${side.name} finished • ${secs(side.finishedMs)}`}
                  className="absolute bottom-0 top-0 w-0.5 -translate-x-1/2 rounded-full bg-zinc-100"
                  style={{ left: `${Math.min(100, (side.finishedMs / durationMs) * 100)}%` }}
                />
              ))}
            </div>
            <input
              type="range"
              min={0}
              max={durationMs}
              step={10}
              value={timeMs}
              aria-label="Shared timeline"
              onChange={(e) => { setPlaying(false); seek(Number(e.target.value)); }}
              className="absolute inset-0 z-10 h-full w-full cursor-pointer opacity-0"
            />
            <div
              style={{ left: `${Math.min(100, (timeMs / durationMs) * 100)}%` }}
              className="pointer-events-none absolute z-20 h-3.5 w-3.5 -translate-x-1/2 rounded-full border-2 border-zinc-950 bg-emerald-400 shadow-md transition-transform group-hover:scale-125"
            />
          </div>
          {sides.length > 1 && markers[1 - selfIdx]?.length > 0 && (
            <TimelineLabelLane markers={markers[1 - selfIdx]} trackWidth={trackWidth} durationMs={durationMs} onSelect={(ms) => { setPlaying(false); seek(ms); }} />
          )}
        </div>
        {markers.some((m) => m.length > 0) && (
          <div className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-[10px] text-zinc-400">
            <span><span className="font-semibold text-emerald-400">▲ {sides[selfIdx].isSelf ? "You" : sides[selfIdx].name}</span> (labels above the line)</span>
            <span><span className="font-semibold text-sky-400">▼ {sides[1 - selfIdx]?.name}</span> (labels below)</span>
            <span><span className="font-mono font-semibold text-teal-400">Pa</span> Pair · <span className="font-mono font-semibold text-sky-400">In</span> Insert · <span className="font-semibold text-zinc-100">|</span> Finish</span>
          </div>
        )}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={togglePlay}
              className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
            >
              {playing ? <Pause className="h-4 w-4" /> : <Play className="h-4 w-4" />}
              {playing ? "Pause" : "Play"}
            </button>
            <button
              type="button"
              onClick={() => { setPlaying(false); seek(0); }}
              aria-label="Back to start"
              className="cursor-pointer rounded-lg border border-zinc-700 p-2 text-zinc-300 hover:bg-zinc-800"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
            <span className="font-mono text-xs tabular-nums text-zinc-300">{secs(timeMs)} / {secs(durationMs)}</span>
          </div>
          <div className="flex items-center gap-1 text-xs">
            <span className="text-zinc-400">Speed:</span>
            {SPEEDS.map((s) => (
              <button
                key={s}
                type="button"
                onClick={() => setSpeed(s)}
                className={`cursor-pointer rounded-md px-2 py-1 font-mono ${speed === s ? "bg-zinc-700 text-white" : "bg-zinc-900 text-zinc-400 hover:bg-zinc-800"}`}
              >
                {s}x
              </button>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

/**
 * Plays both players' solves after the race side by side, simultaneously, on a shared timeline.
 * Each player's moves are played according to their own recorded timestamps (relative to the race start).
 * If neither player has valid move times, synchronized viewing is not possible and an info message is shown.
 */
/** Synchronized viewing data for the two players: null = do not show, sides null = times are invalid. */
function prepareSides(players: SyncPlayer[], meId: string): { sides: Side[] | null; durationMs: number } | null {
  const ordered = [...players].sort((a, b) => Number(b.id === meId) - Number(a.id === meId));
  if (ordered.length !== 2 || ordered.some((p) => !p.replay?.moves?.length)) return null;
  const sides: Side[] = [];
  for (const p of ordered) {
    const timeline = validReplayTimeline(p.replay);
    if (!timeline) return { sides: null, durationMs: 0 };
    sides.push({ id: p.id, name: p.name, isSelf: p.id === meId, finishedMs: p.dnf ? null : p.finishedMs, timeline });
  }
  const durationMs = Math.max(
    1,
    ...sides.map((s) => Math.max(s.finishedMs ?? 0, s.timeline.times[s.timeline.times.length - 1] ?? 0))
  );
  return { sides, durationMs };
}

export function BattleSyncReplay({ room, meId, analysis }: { room: SyncRoom; meId: string; analysis?: AnalysisMap }) {
  const prepared = prepareSides(room.players, meId);

  if (!prepared) return null;
  return (
    <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/40 p-3 md:p-4">
      <div>
        <h3 className="font-semibold">Synchronized replay</h3>
        <p className="mt-0.5 text-xs text-zinc-400">
          Both solves play side by side at the same clock from the start of the race. Jump to any moment with the slider.
        </p>
      </div>
      {prepared.sides ? (
        <SyncPlayerView key={`${room.code}-${room.round}`} scramble={room.scramble} sides={prepared.sides} durationMs={prepared.durationMs} analysis={analysis} />
      ) : (
        <p className="text-xs text-amber-300">
          Synchronized viewing needs valid move times from both players. Because one is missing in this race,
          you can only watch them separately.
        </p>
      )}
    </div>
  );
}
