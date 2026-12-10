"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import SolveReplayModal from "@/components/SolveReplayModal";
import { SharedAnalysis } from "@/components/SharedAnalysis";
import { prepareSharedSolve } from "@/lib/solveSource";
import type { SolveRecord } from "@/types/solve";
import { formatDuration } from "@/lib/formatTime";

type ViewState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "ready"; solve: SolveRecord; hash: string };

const seconds = (ms: number | null | undefined) => (ms == null ? "—" : formatDuration(ms));

/** /share#<data>: decodes the solve in the link, analyzes it with the current analyzer and shows the Replay read-only. */
export default function ShareView() {
  const [view, setView] = useState<ViewState>({ status: "loading" });
  const [replayOpen, setReplayOpen] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      setView({ status: "loading" });
      const hash = window.location.hash;
      const solve = await prepareSharedSolve(hash);
      if (cancelled) return;
      if (!solve) {
        setView({ status: "error" });
        return;
      }
      setView({ status: "ready", solve, hash });
    };
    void load();
    const onHashChange = () => void load();
    window.addEventListener("hashchange", onHashChange);
    return () => {
      cancelled = true;
      window.removeEventListener("hashchange", onHashChange);
    };
  }, []);

  if (view.status === "loading") {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center text-sm text-zinc-400" role="status">
        Loading solve…
      </main>
    );
  }

  if (view.status === "error") {
    return (
      <main className="mx-auto max-w-xl px-4 py-16 text-center">
        <h1 className="text-lg font-bold text-white">This link could not be opened</h1>
        <p className="mt-2 text-sm text-zinc-400">
          The link may have been copied incompletely or be corrupted. Try asking the sender for the link again.
        </p>
        <Link href="/" className="mt-6 inline-block rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400">
          CubeLab&apos;e git
        </Link>
      </main>
    );
  }

  const { solve, hash } = view;
  const cfop = solve.cfop;
  const penaltyText = solve.penalty === "+2" ? " (+2)" : solve.penalty === "DNF" ? " (DNF)" : "";
  const stages: Array<[string, number | null | undefined]> = [
    [cfop ? `${cfop.crossType} (${cfop.crossColor})` : "Cross", cfop?.cross?.durationMs],
    ["F2L", cfop?.f2lTotalMs],
    ["OLL", cfop?.oll?.durationMs],
    ["PLL", cfop?.pll?.durationMs],
  ];

  return (
    <main className="mx-auto max-w-3xl px-4 py-10">
      <p className="text-xs font-semibold uppercase tracking-wider text-emerald-400">Shared solve</p>
      <h1 className="mt-1 font-mono text-4xl font-bold text-white">
        {seconds(solve.durationMs)}
        <span className="text-lg text-zinc-400">{penaltyText}</span>
      </h1>
      <p className="mt-2 text-sm text-zinc-400">
        {solve.htmCount} moves · {solve.tps} TPS
      </p>
      <p className="mt-3 break-words font-mono text-xs text-zinc-400">{solve.scramble}</p>

      {cfop && (
        <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {stages.map(([name, ms]) => (
            <div key={name} className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-3">
              <dt className="text-[11px] text-zinc-400">{name}</dt>
              <dd className="mt-1 font-mono text-lg tabular-nums text-white">{seconds(ms)}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="mt-6 flex flex-wrap gap-3">
        <button
          type="button"
          onClick={() => setReplayOpen(true)}
          className="cursor-pointer rounded-lg bg-emerald-500 px-4 py-2 text-sm font-semibold text-zinc-950 hover:bg-emerald-400"
        >
          Open 3D replay
        </button>
        <Link href="/" className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-200 hover:bg-zinc-800">
          Try your own solve
        </Link>
      </div>
      <SharedAnalysis solve={solve} hash={hash} />
      <p className="mt-6 text-[11px] leading-4 text-zinc-400">
        This solve is carried inside the link; it is not saved on a CubeLab server. The analysis is computed in the viewer&apos;s browser.
      </p>

      {replayOpen && <SolveReplayModal solve={solve} onClose={() => setReplayOpen(false)} />}
    </main>
  );
}
