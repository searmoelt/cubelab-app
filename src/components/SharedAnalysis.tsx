"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { F2lCaseViewer } from "@/components/F2lCaseViewer";
import { usePairCards } from "@/lib/usePairCards";
import type { PairCard } from "@/lib/f2lCase";
import type { LabResult } from "@/lib/f2lEfficiency";
import type { LastLayerCaseResult } from "@/lib/lastLayerRecognition";
import type { SolveRecord } from "@/types/solve";
import { formatDuration } from "@/lib/formatTime";

const seconds = (ms: number | null | undefined) => (ms == null ? "—" : formatDuration(ms));

/** Builds its content once when it approaches the screen, so many stacked 3D cubes are not loaded at the same time. */
function LazyMount({ children, minHeight = 320 }: { children: ReactNode; minHeight?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === "undefined") { setVisible(true); return; } // eslint-disable-line react-hooks/set-state-in-effect -- show immediately if the browser has no support
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) { setVisible(true); observer.disconnect(); }
    }, { rootMargin: "400px" });
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  return <div ref={ref} style={visible ? undefined : { minHeight }}>{visible ? children : null}</div>;
}

function PairAnalysis({ solve, card }: { solve: SolveRecord; card: PairCard }) {
  const [result, setResult] = useState<LabResult | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    if (card.disabledReason) return;
    import("@/lib/f2lEfficiency")
      .then(({ inspectF2lSegment }) => inspectF2lSegment(solve, card.startStep, card.endStep, card.slotId))
      .then((next) => { if (active) setResult(next); })
      .catch((e) => { if (active) setError(e instanceof Error ? e.message : "The pair could not be analyzed."); });
    return () => { active = false; };
  }, [solve, card]);

  const best = result?.ok ? result.candidates[0] : undefined;
  let verdict = "Analyzing…";
  let tone = "text-zinc-400";
  if (card.disabledReason) verdict = card.disabledReason;
  else if (error) { verdict = error; tone = "text-red-300"; }
  else if (result && !result.ok) verdict = result.note;
  else if (result?.ok && best) { verdict = `A verified path ${best.savingHtm} moves shorter exists (${best.htm} HTM)`; tone = "text-emerald-300"; }
  else if (result?.ok) { verdict = "No shorter verified alternative was found; this pair is efficient."; tone = "text-zinc-300"; }

  return (
    <article className="rounded-2xl border border-zinc-800 bg-zinc-900/50 p-4 md:p-5">
      <header className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-semibold text-white">
          P{card.number} · <span className="font-mono">{card.slotId}</span>
        </h3>
        <p className="font-mono text-sm text-zinc-300">{card.htm} moves · {seconds(card.elapsedMs)}</p>
      </header>
      <p className={`mt-1 text-sm ${tone}`} role="status">{verdict}</p>
      {!card.disabledReason && result && (
        <div className="mt-3">
          <LazyMount>
            <F2lCaseViewer
              record={solve}
              startStep={result.selected.startStep}
              endStep={result.selected.endStep}
              slot={{ kind: "lab", id: result.targetSlot }}
              alternatives={result.ok ? result.candidates.map((c, i) => ({ label: c.caseName ?? `Alternative ${i + 1}`, moves: c.moves, frame: "normalized" as const })) : []}
            />
          </LazyMount>
        </div>
      )}
    </article>
  );
}

function LastLayerCard({ label, result }: { label: string; result: LastLayerCaseResult }) {
  const matched = result.status === "matched";
  return (
    <div className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-4">
      <p className="text-xs text-zinc-400">{label}</p>
      <p className="mt-1 text-lg font-semibold text-white">{matched ? result.caseName ?? result.caseId : result.status === "skip" ? "Skipped (already solved)" : "Not recognized"}</p>
      {matched && (
        <dl className="mt-2 grid grid-cols-3 gap-2 text-xs">
          <div><dt className="text-zinc-400">Phase</dt><dd className="font-mono text-zinc-200">{seconds(result.phaseDurationMs)}</dd></div>
          <div><dt className="text-zinc-400">Moves</dt><dd className="font-mono text-zinc-200">{result.htm ?? "—"} HTM</dd></div>
          <div><dt className="text-zinc-400">First move</dt><dd className="font-mono text-zinc-200">{seconds(result.firstMoveDelayMs)}</dd></div>
        </dl>
      )}
    </div>
  );
}

/**
 * Analysis of the shared solve shown directly on the page, without clicking: F2L pairs stacked (each with its own cube
 * animation, side by side when a shorter path exists), then OLL/PLL recognition. The user's own records are not touched.
 */
export function SharedAnalysis({ solve, hash }: { solve: SolveRecord; hash: string }) {
  const cards = usePairCards(solve);
  const [lastLayer, setLastLayer] = useState<{ oll: LastLayerCaseResult; pll: LastLayerCaseResult } | null>(null);

  useEffect(() => {
    let active = true;
    import("@/lib/lastLayerRecognition")
      .then(({ recognizeLastLayerBatch }) => recognizeLastLayerBatch([solve]))
      .then(([result]) => { if (active && result) setLastLayer({ oll: result.oll, pll: result.pll }); })
      .catch(() => { /* if recognition fails the section stays hidden */ });
    return () => { active = false; };
  }, [solve]);

  return (
    <div className="mt-10 space-y-10">
      <section aria-labelledby="f2l-analysis">
        <h2 id="f2l-analysis" className="text-lg font-bold text-white">F2L analysis</h2>
        <p className="mt-1 text-sm text-zinc-400">For each pair your moves and (if any) a shorter path verified on the cube state play side by side. Bright pieces are Cross and that pair.</p>
        <div className="mt-4 space-y-4">
          {cards === null
            ? <p className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 text-sm text-zinc-400">Computing pairs from the cube state…</p>
            : cards.length === 0
            ? <p className="rounded-xl border border-zinc-800 bg-zinc-900/50 p-4 text-sm text-zinc-300">There are no separate pairs in this solve: the slots were ready during Cross (X-Cross) or the F2L section could not be parsed.</p>
            : cards.map((card) => <PairAnalysis key={card.key} solve={solve} card={card} />)}
        </div>
      </section>

      {lastLayer && (
        <section aria-labelledby="ll-analysis">
          <h2 id="ll-analysis" className="text-lg font-bold text-white">OLL / PLL</h2>
          <div className="mt-3 grid gap-3 sm:grid-cols-2">
            <LastLayerCard label="OLL" result={lastLayer.oll} />
            <LastLayerCard label="PLL" result={lastLayer.pll} />
          </div>
        </section>
      )}

      <p className="text-xs text-zinc-400">
        More:{" "}
        <Link href={`/coach/f2l${hash}`} className="text-emerald-300 hover:underline">F2L Lab</Link>{" · "}
        <Link href={`/coach/personal${hash}`} className="text-emerald-300 hover:underline">Personal OLL/PLL</Link>{" · "}
        <Link href={`/coach${hash}`} className="text-emerald-300 hover:underline">General Analysis</Link>
      </p>
    </div>
  );
}
