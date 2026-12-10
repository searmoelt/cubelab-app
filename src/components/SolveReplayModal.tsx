"use client";

import { useEffect, useRef, useState, useCallback, useMemo } from "react";
import { TwistyPlayer } from "cubing/twisty";
import { startHintRefresh } from "@/lib/cubeAppearance";
import type { SolveRecord, CfopStageMetric } from "@/types/solve";
import type { BattleReplayComparison } from "./replay/BattleStageComparison";
import { BattleSidebar } from "./replay/BattleSidebar";
import { ReplayHeader } from "./replay/ReplayHeader";
import { PhaseCards } from "./replay/PhaseCards";
import { CubeAndMoves } from "./replay/CubeAndMoves";
import { TimelineScrubber } from "./replay/TimelineScrubber";
import { ControlBar } from "./replay/ControlBar";
import { buildTimelineMarkers, findSkippedPairings, getActiveStageLabel, stepAtTime } from "./replay/timelineMarkers";

export type { BattleReplayComparison };


interface SolveReplayModalProps {
  solve: SolveRecord;
  onClose: () => void;
  battleComparison?: BattleReplayComparison;
}

export default function SolveReplayModal({ solve, onClose, battleComparison }: SolveReplayModalProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<TwistyPlayer | null>(null);
  const hintRefreshCleanupRef = useRef<(() => void) | null>(null);

  const refreshHints = useCallback(() => {
    hintRefreshCleanupRef.current?.();
    hintRefreshCleanupRef.current = null;
    const player = playerRef.current;
    if (!player) return;
    hintRefreshCleanupRef.current = startHintRefresh(player, () => playerRef.current === player);
  }, []);
  const timelineTrackRef = useRef<HTMLDivElement>(null);
  const [timelineWidth, setTimelineWidth] = useState(320);

  useEffect(() => {
    const track = timelineTrackRef.current;
    if (!track) return;
    const updateWidth = () => setTimelineWidth(Math.max(1, Math.floor(track.getBoundingClientRect().width)));
    updateWidth();
    const observer = new ResizeObserver(updateWidth);
    observer.observe(track);
    return () => observer.disconnect();
  }, []);
  const playTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  const [currentStep, setCurrentStep] = useState<number>(0);
  const [scrubTimeMs, setScrubTimeMs] = useState<number>(0);
  const [isPlaying, setIsPlaying] = useState<boolean>(false);
  const [playbackSpeed, setPlaybackSpeed] = useState<number>(1);

  const totalSteps = solve.moves.length;
  const totalDurationMs = Math.max(solve.durationMs, 1);

  // Visual Skip: there is no separate pairing measurement. Records/telemetry do not change.
  const skippedPairings = useMemo(() => findSkippedPairings(solve.cfop), [solve.cfop]);

  // Phase end markers on the timeline (Pair and Insert separately)
  const timelineMarkers = useMemo(() => buildTimelineMarkers(solve.cfop, totalDurationMs), [solve.cfop, totalDurationMs]);

  const pairingMarkers = useMemo(() => timelineMarkers.filter((mk) => /^B\d+$/.test(mk.label)), [timelineMarkers]);
  const lowerMarkers = useMemo(() => timelineMarkers.filter((mk) => !/^B\d+$/.test(mk.label)), [timelineMarkers]);

  const activeStageLabel = useMemo(() => getActiveStageLabel(solve.cfop, scrubTimeMs), [solve.cfop, scrubTimeMs]);

  const syncCubeToStep = useCallback(
    (stepIndex: number, prevStep?: number, explicitTimeMs?: number) => {
      if (!playerRef.current) return;
      const clamped = Math.max(0, Math.min(stepIndex, totalSteps));

      const targetTime =
        explicitTimeMs !== undefined
          ? explicitTimeMs
          : clamped === 0
          ? 0
          : clamped >= totalSteps
          ? totalDurationMs
          : solve.moves[clamped - 1]?.timestampMs ?? 0;

      setScrubTimeMs(targetTime);

      if (prevStep !== undefined && clamped === prevStep + 1) {
        const nextMove = solve.moves[prevStep];
        if (nextMove) {
          playerRef.current.experimentalAddMove(nextMove.move);
          setCurrentStep(clamped);
          return;
        }
      }

      const appliedMoves = solve.moves
        .slice(0, clamped)
        .map((m) => m.move)
        .join(" ");

      playerRef.current.experimentalSetupAlg = solve.scramble;
      playerRef.current.alg = appliedMoves;
      playerRef.current.jumpToEnd();
      setCurrentStep(clamped);

      refreshHints();
    },
    [solve.moves, solve.scramble, totalSteps, totalDurationMs, refreshHints]
  );

  const handleTimelineScrub = (targetMs: number) => {
    setIsPlaying(false);
    const clampedMs = Math.max(0, Math.min(targetMs, totalDurationMs));

    syncCubeToStep(stepAtTime(solve.moves, clampedMs), undefined, clampedMs);
  };

  const jumpToStage = (metric: CfopStageMetric | null) => {
    if (!metric) return;
    setIsPlaying(false);

    if (metric.startMs <= 0) {
      syncCubeToStep(0, undefined, 0);
      return;
    }

    syncCubeToStep(stepAtTime(solve.moves, metric.startMs), undefined, metric.startMs);
  };

  useEffect(() => {
    if (!containerRef.current) return;

    const player = new TwistyPlayer({
      puzzle: "3x3x3",
      visualization: "3D",
      controlPanel: "none",
      background: "none",
      hintFacelets: "floating",
      cameraLongitude: 0,
      cameraLatitude: 36,
      cameraDistance: 4.9,
      tempoScale: 3.2,
      experimentalSetupAlg: solve.scramble,
      alg: "",
    });

    player.style.width = "100%";
    player.style.height = "100%";
    containerRef.current.innerHTML = "";
    containerRef.current.appendChild(player);
    playerRef.current = player;

    // Also catch meshes created late, after the first successful adjustment.
    refreshHints();

    return () => {
      hintRefreshCleanupRef.current?.();
      hintRefreshCleanupRef.current = null;
      if (playerRef.current === player) playerRef.current = null;
      if (playTimerRef.current) clearTimeout(playTimerRef.current);
    };
  }, [solve.scramble, refreshHints]);

  useEffect(() => {
    if (playerRef.current) {
      playerRef.current.tempoScale = Math.max(2.4, 3.2 * playbackSpeed);
    }
  }, [playbackSpeed]);

  useEffect(() => {
    if (!isPlaying) {
      if (playTimerRef.current) clearTimeout(playTimerRef.current);
      return;
    }

    if (currentStep >= totalSteps) {
      /* eslint-disable react-hooks/set-state-in-effect -- Finish the playback state machine at its terminal step. */
      setIsPlaying(false);
      setScrubTimeMs(totalDurationMs);
      /* eslint-enable react-hooks/set-state-in-effect */
      return;
    }

    const nextMove = solve.moves[currentStep];
    const rawDelay = currentStep === 0 ? 250 : Math.min(Math.max(nextMove.deltaMs, 110), 2000);
    const delay = rawDelay / playbackSpeed;

    playTimerRef.current = setTimeout(() => {
      syncCubeToStep(currentStep + 1, currentStep);
    }, delay);

    return () => {
      if (playTimerRef.current) clearTimeout(playTimerRef.current);
    };
  }, [
    isPlaying,
    currentStep,
    totalSteps,
    solve.moves,
    playbackSpeed,
    syncCubeToStep,
    totalDurationMs,
  ]);

  const togglePlay = () => {
    if (currentStep >= totalSteps) {
      syncCubeToStep(0, undefined, 0);
      setIsPlaying(true);
    } else {
      setIsPlaying((prev) => !prev);
    }
  };

  const isStageActive = (metric: CfopStageMetric | null | undefined) => {
    if (!metric) return false;
    return scrubTimeMs >= metric.startMs && scrubTimeMs <= metric.endMs + 5;
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4 overflow-y-auto">
      <div className={`relative bg-zinc-900 border border-zinc-800 rounded-2xl w-full p-4 md:p-6 shadow-2xl space-y-5 my-auto ${battleComparison ? "max-w-[1230px] lg:pl-[268px]" : "max-w-4xl"}`}>
        {battleComparison && <BattleSidebar battleComparison={battleComparison} />}
        <ReplayHeader solve={solve} onClose={onClose} />
        <PhaseCards cfop={solve.cfop} skippedPairings={skippedPairings} isStageActive={isStageActive} jumpToStage={jumpToStage} />
        <CubeAndMoves
          solve={solve}
          containerRef={containerRef}
          currentStep={currentStep}
          onSelectStep={(step) => { setIsPlaying(false); syncCubeToStep(step); }}
        />
        <TimelineScrubber
          solve={solve}
          scrubTimeMs={scrubTimeMs}
          totalDurationMs={totalDurationMs}
          activeStageLabel={activeStageLabel}
          timelineTrackRef={timelineTrackRef}
          timelineWidth={timelineWidth}
          timelineMarkers={timelineMarkers}
          pairingMarkers={pairingMarkers}
          lowerMarkers={lowerMarkers}
          skippedPairings={skippedPairings}
          onScrub={handleTimelineScrub}
        />
        <ControlBar
          isPlaying={isPlaying}
          playbackSpeed={playbackSpeed}
          onStart={() => { setIsPlaying(false); syncCubeToStep(0, undefined, 0); }}
          onPrevious={() => { setIsPlaying(false); syncCubeToStep(currentStep - 1); }}
          onTogglePlay={togglePlay}
          onNext={() => { setIsPlaying(false); syncCubeToStep(currentStep + 1, currentStep); }}
          onEnd={() => { setIsPlaying(false); syncCubeToStep(totalSteps, undefined, totalDurationMs); }}
          onSpeedChange={setPlaybackSpeed}
        />
      </div>
    </div>
  );
}
