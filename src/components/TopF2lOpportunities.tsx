"use client";

import { useEffect, useState } from "react";
import { F2lCaseViewer } from "@/components/F2lCaseViewer";
import { findF2lOpportunities, groupTopOpportunities, TOP_OPPORTUNITY_COUNT } from "@/lib/f2lOpportunities";
import type { Opportunity } from "@/lib/f2lOpportunities";
import type { SolveRecord } from "@/types/solve";
import { formatDuration } from "@/lib/formatTime";

const seconds = (ms: number) => formatDuration(ms);
const dateText = (ms: number) => new Date(ms).toLocaleDateString("en-US", { day: "numeric", month: "short" });

/**
 * Main section of Auto F2L: all F2L pairs of the recent solves are scanned with the F2L Lab engine and the 5 most
 * valuable improvement opportunities verified on the cube state are shown with 3D comparison and practice. A single solve can also produce suggestions.
 */
export function TopF2lOpportunities({ solves, limit }: { solves: readonly SolveRecord[]; limit: number }) {
  const [items, setItems] = useState<Opportunity[] | null>(null);
  const [progress, setProgress] = useState({ done: 0, total: 0 });
  const [error, setError] = useState("");
  const [openKey, setOpenKey] = useState("");

  useEffect(() => {
    let cancelled = false;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Clear the previous result when starting a new scan.
    setItems(null); setError(""); setProgress({ done: 0, total: 0 }); setOpenKey("");
    if (!solves.length) { setItems([]); return; }
    findF2lOpportunities(solves, {
      limit,
      isCancelled: () => cancelled,
      onProgress: (done, total) => { if (!cancelled) setProgress({ done, total }); },
    }).then((all) => {
      if (cancelled) return;
      setItems(all);
      // The cube of the most valuable opportunity opens by itself.
      setOpenKey(all[0]?.key ?? "");
    }).catch((e) => { if (!cancelled) setError(e instanceof Error ? e.message : "F2L opportunities could not be scanned."); });
    return () => { cancelled = true; };
  }, [solves, limit]);

  const top = items ? groupTopOpportunities(items, TOP_OPPORTUNITY_COUNT) : [];
  const percent = progress.total ? Math.round((progress.done / progress.total) * 100) : 0;

  return (
    <section aria-labelledby="top-f2l" className="space-y-4 rounded-xl border border-emerald-900/60 bg-zinc-900/70 p-5">
      <div>
        <h2 id="top-f2l" className="text-lg font-semibold">Top {TOP_OPPORTUNITY_COUNT} improvement opportunities</h2>
        <p className="mt-1 text-xs text-zinc-400">
          Every F2L pair in your recent solves is tried with the 1282-algorithm F2L library and generated candidates; shorter paths verified on your
          cube state are ranked. Score: moves saved × repeat (the same case +25% each time it is seen) + rotation (+1) + time spent on the pair (+0.2 per second).
        </p>
      </div>

      {items === null && !error && (
        <div aria-live="polite" className="space-y-2">
          <p className="text-sm text-zinc-300">Scanning pairs… {progress.total ? `${progress.done}/${progress.total} (${percent}%)` : ""}</p>
          <div className="h-2 overflow-hidden rounded-full bg-zinc-800"><div className="h-full rounded-full bg-emerald-500 transition-[width]" style={{ width: `${percent}%` }} /></div>
        </div>
      )}
      {error && <p role="alert" className="rounded-lg bg-red-950/30 p-3 text-sm text-red-300">{error}</p>}
      {items && items.length === 0 && (
        <p className="rounded-lg border border-zinc-800 bg-zinc-950 p-4 text-sm text-zinc-300">
          No F2L pair with a shorter verified path was found in these solves. Your pairs are efficient or were ready via X-Cross.
        </p>
      )}

      {top.map((item, i) => {
        const open = openKey === item.key;
        const alternatives = item.result.ok
          ? item.result.candidates.map((c, n) => ({ label: c.caseName ?? `Alternative ${n + 1}`, moves: c.moves, frame: "normalized" as const }))
          : [];
        return (
          <article key={item.key} className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-950/70 p-4">
            <header className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-base font-semibold text-white">
                <span className="mr-2 inline-flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500/15 text-xs text-emerald-300">{i + 1}</span>
                P{item.card.number} · <span className="font-mono">{item.card.slotId}</span>
                <span className="ml-2 text-xs font-normal text-zinc-400">{seconds(item.solve.durationMs)} solve · {dateText(item.solve.createdAt)}</span>
              </h3>
              <p className="font-mono text-sm text-emerald-300">{item.currentHtm} → {item.bestHtm} HTM (−{item.savedMoves})</p>
            </header>
            <div className="flex flex-wrap gap-2 text-[11px]">
              {item.caseName && <span className="rounded-full border border-emerald-800 px-2 py-0.5 text-emerald-300">{item.caseName}</span>}
              {item.frequency > 1 && <span className="rounded-full border border-amber-800 px-2 py-0.5 text-amber-300">seen {item.frequency} times</span>}
              {item.card.hasRotation && <span className="rounded-full border border-zinc-700 px-2 py-0.5 text-zinc-300">includes a rotation</span>}
              <span className="rounded-full border border-zinc-700 px-2 py-0.5 text-zinc-400">{seconds(item.card.elapsedMs)} spent</span>
              <span className="rounded-full border border-zinc-700 px-2 py-0.5 text-zinc-400">puan {item.score.toFixed(1)}</span>
            </div>
            {item.similar.length > 0 && (
              <p className="text-xs text-zinc-400">
                The same case also: {item.similar.slice(0, 4).map((o) => `P${o.card.number} · ${o.card.slotId} (${dateText(o.solve.createdAt)}, −${o.savedMoves})`).join(", ")}
                {item.similar.length > 4 ? ` and ${item.similar.length - 4} more` : ""}
              </p>
            )}
            <button
              type="button" aria-expanded={open}
              onClick={() => setOpenKey(open ? "" : item.key)}
              className="cursor-pointer rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400"
            >{open ? "Close cube" : "Compare on the cube and practice"}</button>
            {open && (
              <F2lCaseViewer
                key={item.key} record={item.solve}
                startStep={item.result.selected.startStep} endStep={item.result.selected.endStep}
                slot={{ kind: "lab", id: item.result.targetSlot }}
                alternatives={alternatives}
              />
            )}
          </article>
        );
      })}
      {items && items.length > top.length && (
        <p className="text-xs text-zinc-400">{items.length} opportunities found in total; identical cases are grouped and the {top.length} highest-scoring cases are shown.</p>
      )}
    </section>
  );
}
