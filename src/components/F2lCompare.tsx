"use client";

import { useEffect, useRef, useState } from "react";
import { TwistyPlayer } from "cubing/twisty";
import { Play, RotateCcw } from "lucide-react";
import { buildHighlightMask, htmOf } from "@/lib/f2lCase";
import type { CaseSetup } from "@/lib/f2lCase";

const SPEEDS = [0.5, 1, 2] as const;
const BASE_TEMPO = 1.6;

function MoveLine({ moves, tone }: { moves: readonly string[]; tone: "own" | "alt" }) {
  return (
    <p className={`mt-2 break-words text-center font-mono text-xs leading-5 ${tone === "alt" ? "text-emerald-200" : "text-zinc-300"}`}>
      {moves.length ? moves.join(" ") : "—"}
    </p>
  );
}

/**
 * Plays the user's own moves and (if any) the alternative side by side, simultaneously, from the same starting state.
 * Cross + target slot (+ protected slots) are shown bright, the remaining pieces dimmed. Visual only; data does not change.
 * The moves are in the RAW frame (what the user sees).
 */
export function F2lCompare({
  setup, ownMoves, altMoves, ownLabel = "Your solution", altLabel = "Alternative",
}: {
  setup: CaseSetup;
  ownMoves: readonly string[];
  altMoves?: readonly string[] | null;
  ownLabel?: string;
  altLabel?: string;
}) {
  const ownRef = useRef<HTMLDivElement>(null);
  const altRef = useRef<HTMLDivElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const playersRef = useRef<TwistyPlayer[]>([]);
  const [speed, setSpeed] = useState<(typeof SPEEDS)[number]>(1);
  const speedRef = useRef(speed);
  useEffect(() => { speedRef.current = speed; }, [speed]);

  const hasAlt = Boolean(altMoves && altMoves.length);
  const ownKey = ownMoves.join(" ");
  const altKey = altMoves ? altMoves.join(" ") : "";

  useEffect(() => {
    const mask = buildHighlightMask(setup);
    const created: TwistyPlayer[] = [];
    const targets: Array<[HTMLDivElement | null, string]> = [[ownRef.current, ownKey]];
    if (hasAlt) targets.push([altRef.current, altKey]);
    for (const [el, alg] of targets) {
      if (!el) continue;
      const player = new TwistyPlayer({
        puzzle: "3x3x3", visualization: "3D", controlPanel: "none", background: "none",
        hintFacelets: "none", cameraLatitude: 28, cameraLongitude: 24, cameraDistance: 5,
        tempoScale: BASE_TEMPO * speedRef.current,
        experimentalSetupAlg: setup.setupAlg, experimentalSetupAnchor: "start",
        alg, experimentalStickeringMaskOrbits: mask,
      });
      player.style.width = "100%";
      player.style.height = "100%";
      el.innerHTML = "";
      el.appendChild(player);
      created.push(player);
    }
    playersRef.current = created;
    // Show the starting state; the animation starts by itself once when the component becomes visible on screen
    // (cubes at the bottom of the page do not play until the user scrolls there).
    created.forEach((p) => p.jumpToStart());
    let timer: ReturnType<typeof setTimeout> | null = null;
    const start = () => { timer = setTimeout(() => created.forEach((p) => { p.jumpToStart(); p.play(); }), 350); };
    const root = rootRef.current;
    let observer: IntersectionObserver | null = null;
    if (root && typeof IntersectionObserver !== "undefined") {
      observer = new IntersectionObserver((entries) => {
        if (entries.some((e) => e.isIntersecting)) { observer?.disconnect(); start(); }
      }, { threshold: 0.4 });
      observer.observe(root);
    } else {
      start();
    }
    return () => {
      observer?.disconnect();
      if (timer) clearTimeout(timer);
      created.forEach((p) => p.remove());
      playersRef.current = [];
    };
  }, [setup, ownKey, altKey, hasAlt]);

  useEffect(() => {
    playersRef.current.forEach((p) => { p.tempoScale = BASE_TEMPO * speed; });
  }, [speed]);

  const replay = () => playersRef.current.forEach((p) => { p.jumpToStart(); p.play(); });
  const rewind = () => playersRef.current.forEach((p) => { p.pause(); p.jumpToStart(); });

  const ownHtm = htmOf(ownMoves);
  const altHtm = altMoves ? htmOf(altMoves) : 0;

  return (
    <div ref={rootRef} className="space-y-3">
      <div className={`grid gap-3 ${hasAlt ? "sm:grid-cols-2" : ""}`}>
        <div className="rounded-xl border border-zinc-800 bg-zinc-950/60 p-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-semibold">{ownLabel}</span>
            <span className="font-mono text-xs text-zinc-300">{ownHtm} HTM</span>
          </div>
          <div ref={ownRef} className="mt-1 h-[210px] w-full sm:h-[240px]" role="img" aria-label={`${ownLabel} (${ownHtm} moves)`} />
          <MoveLine moves={ownMoves} tone="own" />
        </div>
        {hasAlt && (
          <div className="rounded-xl border border-emerald-900/70 bg-emerald-950/10 p-3">
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-semibold text-emerald-300">{altLabel}</span>
              <span className="font-mono text-xs text-emerald-300">
                {altHtm} HTM{ownHtm > altHtm ? ` · −${ownHtm - altHtm}` : ""}
              </span>
            </div>
            <div ref={altRef} className="mt-1 h-[210px] w-full sm:h-[240px]" role="img" aria-label={`${altLabel} (${altHtm} moves)`} />
            <MoveLine moves={altMoves ?? []} tone="alt" />
          </div>
        )}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button type="button" onClick={replay} className="flex cursor-pointer items-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-1.5 text-sm font-semibold text-zinc-950 hover:bg-emerald-400">
            <Play className="h-4 w-4" /> Watch from start
          </button>
          <button type="button" onClick={rewind} aria-label="Rewind" className="cursor-pointer rounded-lg border border-zinc-700 p-2 text-zinc-300 hover:bg-zinc-800">
            <RotateCcw className="h-4 w-4" />
          </button>
        </div>
        <div className="flex items-center gap-1 text-xs">
          <span className="text-zinc-400">Speed:</span>
          {SPEEDS.map((s) => (
            <button key={s} type="button" onClick={() => setSpeed(s)} className={`cursor-pointer rounded-md px-2 py-1 font-mono ${speed === s ? "bg-zinc-700 text-white" : "bg-zinc-900 text-zinc-400 hover:bg-zinc-800"}`}>{s}x</button>
          ))}
        </div>
      </div>
      <p className="text-[11px] leading-4 text-zinc-400">
        Bright pieces: Cross, the target slot{setup.protectedSlots.length ? " and the previously solved slots" : ""}. Dimmed pieces do not matter in this case.
        {hasAlt && " Both cubes play simultaneously from the same start; in the alternative the position of the other pieces may differ."}
      </p>
    </div>
  );
}
