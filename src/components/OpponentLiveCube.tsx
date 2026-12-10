"use client";

import { useEffect, useRef } from "react";
import { TwistyPlayer } from "cubing/twisty";
import { adaptiveAnimation } from "@/lib/adaptiveCubeAnimation";
import { startHintRefresh } from "@/lib/cubeAppearance";
import { isRotationMove } from "@/lib/cubeHelpers";

/** If more new moves than this pile up at once, it jumps straight to the final state instead of animating. */
const MAX_ANIMATED_BACKLOG = 8;

/**
 * Shows the opponent's cube live. `moves` must be an append-only list: new moves
 * are queued and played with animation; if the list shrinks or the scramble changes the cube jumps straight to that state.
 * Visual only; it does not change any solve/time data.
 */
export function OpponentLiveCube({ scramble, moves }: { scramble: string; moves: readonly string[] }) {
  const containerRef = useRef<HTMLDivElement>(null);
  const playerRef = useRef<TwistyPlayer | null>(null);
  const hintCleanupRef = useRef<(() => void) | null>(null);
  const queueRef = useRef<string[]>([]);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const appliedRef = useRef(0);
  const setupRef = useRef<string | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;

    const clearQueue = () => {
      queueRef.current = [];
      if (timerRef.current) clearTimeout(timerRef.current);
      timerRef.current = null;
    };
    const drain = () => {
      const player = playerRef.current;
      const next = queueRef.current.shift();
      if (!player || !next) {
        timerRef.current = null;
        if (player) player.tempoScale = 3.6;
        return;
      }
      const { tempo, spacingMs } = adaptiveAnimation(3.6, isRotationMove(next) ? 65 : 28, queueRef.current.length);
      player.tempoScale = tempo;
      player.experimentalAddMove(next);
      timerRef.current = setTimeout(drain, spacingMs);
    };

    let player = playerRef.current;
    if (!player) {
      player = new TwistyPlayer({
        puzzle: "3x3x3", visualization: "3D", controlPanel: "none", background: "none",
        hintFacelets: "floating", cameraLongitude: 0, cameraLatitude: 38, cameraDistance: 4.7,
        tempoScale: 3.6, experimentalSetupAlg: "", alg: "",
      });
      player.style.width = "100%";
      player.style.height = "100%";
      el.appendChild(player);
      playerRef.current = player;
      setupRef.current = null;
      appliedRef.current = 0;
    }
    const current = player;

    const jumpTo = () => {
      clearQueue();
      current.experimentalSetupAlg = scramble;
      current.alg = moves.join(" ");
      current.jumpToEnd();
      appliedRef.current = moves.length;
      setupRef.current = scramble;
      hintCleanupRef.current?.();
      hintCleanupRef.current = startHintRefresh(current, () => playerRef.current === current);
    };

    if (setupRef.current !== scramble || moves.length < appliedRef.current) {
      jumpTo();
    } else if (moves.length > appliedRef.current) {
      const fresh = moves.slice(appliedRef.current);
      if (fresh.length + queueRef.current.length > MAX_ANIMATED_BACKLOG) {
        jumpTo();
      } else {
        queueRef.current.push(...fresh);
        appliedRef.current = moves.length;
        if (!timerRef.current) drain();
      }
    }
  }, [scramble, moves]);

  useEffect(() => () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
    queueRef.current = [];
    hintCleanupRef.current?.();
    hintCleanupRef.current = null;
    playerRef.current?.remove();
    playerRef.current = null;
    setupRef.current = null;
    appliedRef.current = 0;
  }, []);

  return <div ref={containerRef} className="h-full w-full" aria-label="Opponent's cube (live)" role="img" />;
}
