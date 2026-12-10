"use client";

import { useCallback, useEffect, useState } from "react";
import type { SolveRecord } from "@/types/solve";
import type { LabResult, LabSetup } from "@/lib/f2lEfficiency";
import { F2lCaseViewer } from "@/components/F2lCaseViewer";
import { SharedSolveBanner } from "@/components/SharedSolveBanner";
import { readSolveSource } from "@/lib/solveSource";
import { usePairCards } from "@/lib/usePairCards";
import type { PairCard } from "@/lib/f2lCase";
import { formatDuration } from "@/lib/formatTime";

const formatMs = (ms: number) => formatDuration(ms);

export default function F2lEfficiencyPage() {
  const [solves, setSolves] = useState<SolveRecord[]>([]);
  const [solveId, setSolveId] = useState("");
  const [setup, setSetup] = useState<LabSetup | null>(null);
  const [slotId, setSlotId] = useState("");
  const [startStep, setStartStep] = useState(0);
  const [endStep, setEndStep] = useState(0);
  const [result, setResult] = useState<LabResult | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [activeCard, setActiveCard] = useState("");
  const [shared, setShared] = useState(false);

  const load = useCallback(async () => {
    try {
      const source = await readSolveSource();
      setShared(source.shared);
      const raw = source.raw;
      if (!raw) { setSolves([]); setError("No saved solves yet."); return; }
      const entries: unknown = JSON.parse(raw);
      if (!Array.isArray(entries)) throw new Error("Unexpected record format.");
      const clean = entries.filter((s): s is SolveRecord =>
        s != null && typeof s === "object" && typeof s.id === "string" && typeof s.durationMs === "number" && Array.isArray(s.moves) && Boolean(s.cfop?.cross)
      ).sort((a, b) => b.createdAt - a.createdAt).slice(0, 100);
      setSolves(clean);
      setSolveId((prior) => clean.some((s) => s.id === prior) ? prior : clean[0]?.id ?? "");
      setError(clean.length ? "" : "There is no solve record with CFOP data.");
    } catch (e) { setError(e instanceof Error ? e.message : "Records could not be read."); }
  }, []);
  // eslint-disable-next-line react-hooks/set-state-in-effect -- Restore browser-only records after hydration.
  useEffect(() => { void load(); }, [load]);

  const chosen = solves.find((s) => s.id === solveId);
  useEffect(() => {
    let active = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Clear the previous solve before loading its replacement.
    setSetup(null); setResult(null);
    if (!chosen) return;
    import("@/lib/f2lEfficiency").then(({ prepareEfficiencyLab }) => prepareEfficiencyLab(chosen)).then((data) => {
      if (!active) return;
      setSetup(data);
      setStartStep(data.recommendedStartStep);
      setEndStep(data.recommendedEndStep);
      const suggested = chosen.cfop?.f2lPairs?.find((p) => !p.isXCross);
      setSlotId(data.slots.find((s) => s.id === suggested?.slotId)?.id ?? data.slots[0]?.id ?? "");
      setError("");
    }).catch((e) => { if (active) setError(e instanceof Error ? e.message : "Cube information could not be prepared."); });
    return () => { active = false; };
  }, [chosen]);

  async function analyze(range?: { slot: string; start: number; end: number }) {
    if (!chosen || !setup) return;
    const slot = range?.slot ?? slotId, start = range?.start ?? startStep, end = range?.end ?? endStep;
    setBusy(true); setError(""); setResult(null);
    try {
      const { inspectF2lSegment } = await import("@/lib/f2lEfficiency");
      const next = await inspectF2lSegment(chosen, start, end, slot);
      setResult(next);
    } catch (e) { setError(e instanceof Error ? e.message : "An error occurred during the analysis."); }
    finally { setBusy(false); }
  }

  const cards: PairCard[] = usePairCards(chosen) ?? [];

  function optimizeCard(card: PairCard) {
    setActiveCard(card.key);
    setSlotId(card.slotId); setStartStep(card.startStep); setEndStep(card.endStep);
    void analyze({ slot: card.slotId, start: card.startStep, end: card.endStep });
  }

  return (
    <main className="min-h-[calc(100dvh-6rem)] bg-zinc-950 text-zinc-100 p-4 md:p-6">
      <div className="max-w-6xl mx-auto space-y-6">
        <SharedSolveBanner shared={shared} />
        <header className="border-b border-zinc-800 pb-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">F2L <span className="text-emerald-400">Lab</span></h1>
            <p className="text-sm text-zinc-400 mt-1">Pick an F2L slot · measure the moves you used · inspect verified short alternatives</p>
          </div>
          <button type="button" className="border border-zinc-700 rounded-lg px-3 py-2 text-sm hover:bg-zinc-900" onClick={load}>Refresh records</button>
        </header>

        <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
          <h2 className="font-semibold text-lg">1. Pick the solve to inspect</h2>
          <select aria-label="Solve" className="w-full bg-zinc-950 border border-zinc-700 p-3 rounded-lg text-sm" value={solveId} onChange={(e) => setSolveId(e.target.value)}>
            {solves.length === 0 && <option value="">No valid solve record</option>}
            {solves.map((s) => <option key={s.id} value={s.id}>{formatMs(s.durationMs)} · {new Date(s.createdAt).toLocaleString("en-US")} · {s.htmCount} HTM</option>)}
          </select>
          {setup && <p className="text-xs text-zinc-400">Cross: {setup.crossColor} · Move record: {setup.movesCount} · Suggested start: after step {setup.recommendedStartStep}</p>}
        </section>

        <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
          <h2 className="font-semibold text-lg">2. Pick a pair</h2>
          {cards.length > 0 ? (
            <>
              <p className="text-sm text-zinc-400">The F2L pairs in this solve. Tap one; we measure your moves and, if a shorter path exists, show it side by side on the cube.</p>
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {cards.map((card) => (
                  <div key={card.key} className={`rounded-xl border p-4 space-y-3 ${activeCard === card.key ? "border-emerald-500 bg-emerald-500/5" : "border-zinc-800 bg-zinc-950"}`}>
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="font-semibold">P{card.number} · <span className="font-mono">{card.slotId}</span></span>
                      <span className="font-mono text-sm text-zinc-300">{card.htm} moves</span>
                    </div>
                    <p className="text-xs text-zinc-400">{formatMs(card.elapsedMs)} · moves {card.startStep + 1}–{card.endStep}{card.hasRotation ? " · includes a rotation" : ""}</p>
                    {card.disabledReason ? <p className="text-xs text-amber-300">{card.disabledReason}</p> : (
                      <button type="button" disabled={!setup || busy} onClick={() => optimizeCard(card)} className="w-full rounded-lg bg-emerald-500 px-3 py-2 text-sm font-semibold text-black hover:bg-emerald-400 disabled:opacity-40">
                        {busy && activeCard === card.key ? "Verifying…" : `Optimize P${card.number}`}
                      </button>
                    )}
                  </div>
                ))}
              </div>
            </>
          ) : (
            <p className="text-sm text-zinc-400">No automatic pair card could be extracted from this solve (e.g. all slots were ready via X-Cross). You can select the range manually below.</p>
          )}
          <details className="rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
            <summary className="cursor-pointer text-sm text-zinc-300">Advanced: select the move range manually</summary>
            <div className="mt-3 space-y-4">
              <p className="text-sm text-zinc-400">Moves after the start are analyzed, including the end step. E.g. selecting 25–35 covers moves 26–35.</p>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <label className="text-xs text-zinc-400 space-y-2">Target F2L slot
                  <select aria-label="Target F2L slot" className="w-full bg-zinc-950 border border-zinc-700 p-3 rounded-lg text-base text-white" value={slotId} onChange={(e) => { setSlotId(e.target.value); setResult(null); setActiveCard(""); }}>
                    {setup?.slots.map((s) => <option key={s.id} value={s.id}>{s.id}</option>)}
                  </select>
                </label>
                <label className="text-xs text-zinc-400 space-y-2">Start (after how many moves?)
                  <input aria-label="Start step" type="number" min="0" max={setup?.movesCount ?? 100} value={startStep} onChange={(e) => { setStartStep(Number(e.target.value)); setResult(null); setActiveCard(""); }} className="w-full bg-zinc-950 border border-zinc-700 p-3 rounded-lg text-base text-white" />
                </label>
                <label className="text-xs text-zinc-400 space-y-2">End (after how many moves?)
                  <input aria-label="End step" type="number" min="1" max={setup?.movesCount ?? 100} value={endStep} onChange={(e) => { setEndStep(Number(e.target.value)); setResult(null); setActiveCard(""); }} className="w-full bg-zinc-950 border border-zinc-700 p-3 rounded-lg text-base text-white" />
                </label>
              </div>
              <button type="button" onClick={() => void analyze()} disabled={!setup || busy || !slotId} className="rounded-lg bg-emerald-500 text-black font-semibold px-5 py-3 disabled:opacity-40 hover:bg-emerald-400">
                {busy ? "Verifying cube states…" : "Analyze F2L efficiency"}
              </button>
            </div>
          </details>
          {error && <p role="alert" className="text-red-300 bg-red-950/30 rounded-lg p-3 text-sm">{error}</p>}
        </section>

        {result && <section className="rounded-xl border border-zinc-800 bg-zinc-900/60 p-5 space-y-4">
          <h2 className="font-semibold text-lg">3. Analysis result</h2>
          <div className="grid sm:grid-cols-3 gap-3">
            <div className="rounded-lg bg-zinc-950 p-4"><p className="text-xs text-zinc-400">Target</p><p className="font-mono text-lg mt-1">{result.targetSlot}</p></div>
            <div className="rounded-lg bg-zinc-950 p-4"><p className="text-xs text-zinc-400">Moves you used</p><p className="font-mono text-lg mt-1">{result.selected.htm} HTM</p></div>
            <div className="rounded-lg bg-zinc-950 p-4"><p className="text-xs text-zinc-400">Time elapsed</p><p className="font-mono text-lg mt-1">{formatMs(result.selected.elapsedMs)}</p></div>
          </div>
          <p className={result.ok ? "text-emerald-300 text-sm" : "text-amber-300 text-sm"}>{result.note}</p>
          <div className="space-y-1"><p className="text-xs text-zinc-400">Your move sequence</p><p className="font-mono text-sm break-words rounded-lg bg-zinc-950 p-3">{result.selected.moveSequence}</p></div>
          <p className="text-xs text-zinc-400">Preserved previously solved slots: {result.protectedSlots.length ? result.protectedSlots.join(", ") : "None"}. Reference faces are in the normalized cube frame.</p>
          {chosen && result.selected.endStep > result.selected.startStep && (
            <div className="space-y-3">
              <h3 className="font-semibold">{result.ok && result.candidates.length ? "Compare on the cube" : "Watch the case on the cube"}</h3>
              <F2lCaseViewer
                key={`${chosen.id}-${result.targetSlot}-${result.selected.startStep}-${result.selected.endStep}`}
                record={chosen}
                startStep={result.selected.startStep}
                endStep={result.selected.endStep}
                slot={{ kind: "lab", id: result.targetSlot }}
                alternatives={result.ok ? result.candidates.map((c, i) => ({ label: c.caseName ?? `Alternative ${i + 1}`, moves: c.moves, frame: "normalized" as const })) : []}
              />
            </div>
          )}
          {result.ok && result.candidates.length > 0 && <details className="space-y-3 rounded-lg border border-zinc-800 bg-zinc-950/60 p-3">
            <summary className="cursor-pointer text-sm text-zinc-300">Algorithm texts (normalized frame) and copying</summary>
            <h3 className="sr-only">Candidate algorithms</h3>
            {result.candidates.map((c, i) => <div key={c.algorithm} className="bg-zinc-950 border border-zinc-800 rounded-lg p-4 space-y-2">
              <div className="flex justify-between gap-2"><span className="font-medium text-sm">{c.caseName ?? `Alternative ${i + 1}`}</span><span className="text-emerald-400 text-sm font-mono">{c.htm} HTM · {c.savingHtm} moves shorter</span></div>
              <p className="font-mono text-sm break-words">{c.algorithm}</p>
              <button type="button" className="border border-zinc-700 hover:bg-zinc-800 rounded px-2 py-1 text-xs" onClick={() => navigator.clipboard.writeText(c.algorithm)}>Copy algorithm</button>
            </div>)}
            <p className="text-xs text-zinc-400">{result.generatedCount} candidates tried. {result.validCount} short candidates satisfied the Cross + target slot + protected slot conditions. The position of other pieces may change. These texts are in the normalized cube frame; on the cube and in practice they are converted to the orientation you see.</p>
          </details>}
          {result.ok && result.candidates.length === 0 && <p className="text-zinc-400 text-sm">No shorter suitable algorithm was found in this candidate pool. {result.generatedCount} candidates tried.</p>}
        </section>}

      </div>
    </main>
  );
}
