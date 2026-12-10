"use client";

import { useEffect, useMemo, useState } from "react";
import type { SolveRecord } from "@/types/solve";
import type { AutoF2lReport, F2lAttempt } from "@/lib/autoF2lCoach";
import { F2lCaseViewer } from "@/components/F2lCaseViewer";
import { TopF2lOpportunities } from "@/components/TopF2lOpportunities";
import { SharedSolveBanner } from "@/components/SharedSolveBanner";
import { readSolveSource } from "@/lib/solveSource";
import { loadDemoSolve } from "@/lib/demoSolve";
import { formatDuration } from "@/lib/formatTime";

const seconds = (ms: number) => formatDuration(ms);

export default function AutomaticF2lCoach() {
  const [limit, setLimit] = useState(30);
  const [refresh, setRefresh] = useState(0);
  const [report, setReport] = useState<AutoF2lReport | null>(null);
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [showAll, setShowAll] = useState(false);
  const [records, setRecords] = useState<Record<string, SolveRecord>>({});
  const [solveList, setSolveList] = useState<SolveRecord[]>([]);
  const [openKey, setOpenKey] = useState("");
  const [shared, setShared] = useState(false);
  const [demo, setDemo] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      setBusy(true); setReport(null); setSolveList([]); setError(""); setProgress(0);
      try {
        let solves: SolveRecord[];
        if (demo) {
          solves = [await loadDemoSolve()];
        } else {
          const source = await readSolveSource();
          if (!cancelled) setShared(source.shared);
          const raw = source.raw;
          if (!raw) throw new Error("No saved solves were found in the browser.");
          const parsed: unknown = JSON.parse(raw);
          if (!Array.isArray(parsed)) throw new Error("The solve record format is not an array.");
          solves = parsed.filter((s): s is SolveRecord =>
            !!s && typeof s === "object" && typeof s.id === "string" && typeof s.createdAt === "number" &&
            typeof s.durationMs === "number" && typeof s.scramble === "string" && Array.isArray(s.moves) &&
            s.moves.every((m: unknown) => !!m && typeof m === "object" && typeof (m as {move?: unknown}).move === "string")
          );
          if (!solves.length) throw new Error("There are no valid solve records that can be analyzed.");
        }
        // The new F2L opportunities are scanned without waiting for the old report.
        if (!cancelled) setSolveList(solves);
        const { buildAutoF2lReport } = await import("@/lib/autoF2lCoach");
        const computed = await buildAutoF2lReport(solves, limit, (n, total) => {
          if (!cancelled) setProgress(Math.round(n / total * 100));
        });
        if (!cancelled) {
          setReport(computed);
          setRecords(Object.fromEntries(solves.map((s) => [s.id, s])));
          setOpenKey("");
        }
      } catch (e) {
        if (!cancelled) setError(e instanceof Error ? e.message : "An error occurred during the automatic analysis.");
      } finally {
        if (!cancelled) setBusy(false);
      }
    }
    void run();
    return () => { cancelled = true; };
  }, [limit, refresh, demo]);

  const groups = useMemo(() => {
    const slots = new Map<string, { count: number; total: number; clean: number }>();
    for (const a of report?.attempts ?? []) {
      const current = slots.get(a.slotId) ?? { count: 0, total: 0, clean: 0 };
      current.count++;
      current.total += a.htm;
      if (a.quality === "clean") current.clean++;
      slots.set(a.slotId, current);
    }
    return [...slots.entries()].sort((a, b) => b[1].count - a[1].count);
  }, [report]);

  return (
    <main className="min-h-[calc(100dvh-6rem)] bg-zinc-950 text-zinc-100 p-4 md:p-6">
      <div className="mx-auto max-w-6xl space-y-6">
        <SharedSolveBanner shared={shared} />
        <header className="flex flex-wrap items-center justify-between gap-4 border-b border-zinc-800 pb-4">
          <div>
            <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">Auto <span className="text-emerald-400">F2L</span></h1>
            <p className="mt-1 text-sm text-zinc-400">Scan the F2L pairs in your solves, find verified shorter paths and practice them.</p>
          </div>
          <div className="flex items-center gap-2">
            <label htmlFor="auto-f2l-limit" className="text-xs text-zinc-400">Last</label>
            <select id="auto-f2l-limit" value={limit} onChange={e => setLimit(Number(e.target.value))} className="rounded-lg border border-zinc-700 bg-zinc-900 p-2 text-sm">
              {[10, 30, 50, 100].map(n => <option key={n} value={n}>{n} solves</option>)}
            </select>
            <button type="button" className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2 text-sm hover:bg-zinc-800" onClick={() => setRefresh(n => n + 1)}>Rescan</button>
          </div>
        </header>

        {busy && <section aria-live="polite" className="rounded-xl border border-zinc-800 bg-zinc-900 p-6 space-y-3">
          <p className="text-sm text-zinc-300">Solves are being analyzed automatically… {progress}%</p>
          <div className="h-2 overflow-hidden rounded-full bg-zinc-800"><div className="h-full rounded-full bg-emerald-500" style={{ width: `${progress}%` }}/></div>
        </section>}
        {error && (
          <div role="alert" className="space-y-3 rounded-lg border border-red-900/60 bg-red-950/30 p-4 text-sm text-red-200">
            <p>{error}</p>
            {!demo && !shared && (
              <button type="button" onClick={() => setDemo(true)} className="cursor-pointer rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400">
                Try with a sample solve
              </button>
            )}
          </div>
        )}
        {demo && (
          <p className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-emerald-900/60 bg-emerald-950/30 p-3 text-xs text-emerald-200">
            <span>Showing a sample solve. Your records are not affected.</span>
            <button type="button" onClick={() => setDemo(false)} className="cursor-pointer rounded-md border border-emerald-800 px-2 py-1 hover:bg-emerald-900/40">Back to my solves</button>
          </p>
        )}

        {solveList.length > 0 && <TopF2lOpportunities solves={solveList} limit={limit} />}

        {report && <details className="group rounded-xl border border-zinc-800 bg-zinc-900/40 p-4">
          <summary className="cursor-pointer text-sm font-semibold text-zinc-200">Advanced statistics and history report</summary>
          <div className="mt-4 space-y-6">
          <section className="grid grid-cols-2 gap-3 md:grid-cols-5">
            {[
              ["Scanned", `${report.solveCount} solve`],
              ["Verified F2L", `${report.validSolveCount} solve`],
              ["X-Cross seen", `${report.xcrossSolveCount} solve`],
              ["Clean candidate ranges", `${report.cleanCount} pair`],
              ["Repeated cases", `${report.repeatedCases} cases`],
            ].map(([label, value]) => <div key={label} className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
              <p className="text-xs text-zinc-400">{label}</p><p className="mt-2 text-lg font-semibold font-mono">{value}</p>
            </div>)}
          </section>

          <section className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/70 p-5">
              <h2 className="text-lg font-semibold">F2L move efficiency</h2>
              <p className="text-sm text-zinc-300">In {report.cleanCount} clean candidate ranges the average is <strong>{report.averageCleanHtm?.toFixed(1) ?? "—"} HTM</strong>; the median is <strong>{report.medianCleanHtm?.toFixed(1) ?? "—"} HTM</strong>.</p>
              <p className="text-xs text-zinc-400">Averages are computed only from reliable candidate ranges; the difficulty of F2L cases can vary.</p>
              <div className="space-y-2">
                {groups.map(([id, value]) => <div key={id} className="flex items-center justify-between gap-3 border-b border-zinc-800/80 pb-2 text-sm">
                  <span className="font-mono font-medium">{id}</span>
                  <span className="text-zinc-400">{value.count} ranges · {value.clean} clean · {(value.total / value.count).toFixed(1)} HTM avg.</span>
                </div>)}
              </div>
            </div>
            <div className="space-y-3 rounded-xl border border-zinc-800 bg-zinc-900/70 p-5">
              <h2 className="text-lg font-semibold">Coach observations</h2>
              <p className="text-sm text-zinc-300">{report.distinctCases} distinct, strictly matched starting cases were seen. {report.repeatedCases} of them repeated.</p>
              {report.opportunities.length ? <p className="text-emerald-300 text-sm">Found {report.opportunities.length} comparison opportunities verified from past solves.</p>
                : <p className="text-amber-200 text-sm">No shorter alternative for the same case has been found in your history yet.</p>}
              <p className="text-sm text-zinc-400">{report.ambiguousCount} automatic ranges were excluded from comparison because of nested F2L events / rotations.</p>
            </div>
          </section>

          <section className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-5 space-y-4">
            <div><h2 className="text-lg font-semibold">Opportunities verified from your history</h2>
              <p className="mt-1 text-xs text-zinc-400">From your own past solves: same case · the old solve&apos;s move was verified · the current Cross and preserved slots are solved at the end.</p></div>
            {!report.opportunities.length && <p className="rounded-lg border border-zinc-800 bg-zinc-950 p-4 text-sm text-zinc-400">No matching shorter alternative yet. As you save more solves, repeated cases may increase. For now you can see the analyzed pairs below.</p>}
            {report.opportunities.map((o, i) => <div key={`${o.solveId}-${o.slotId}-${i}`} className="space-y-3 rounded-lg border border-zinc-700/80 bg-zinc-950 p-4">
              <div className="flex flex-wrap justify-between gap-2"><h3 className="font-semibold">{o.slotId} · Same case</h3><span className="text-emerald-400 font-mono text-sm">{o.currentHtm} → {o.alternativeHtm} HTM (−{o.savedMoves})</span></div>
              <div className="grid gap-3 md:grid-cols-2">
                <div><p className="text-xs text-zinc-400 mb-1">Moves you used</p><p className="font-mono text-sm break-words">{o.currentSequence}</p></div>
                <div><p className="text-xs text-zinc-400 mb-1">Alternative verified from history</p><p className="font-mono text-sm break-words text-emerald-200">{o.alternativeSequence}</p></div>
              </div>
              {(() => {
                const key = `${o.solveId}-${o.slotId}-${i}`;
                const record = records[o.solveId];
                const open = openKey === key;
                return <>
                  <div className="flex flex-wrap gap-2">
                    {record && <button type="button" aria-expanded={open} className="rounded-lg bg-emerald-500 px-3 py-1.5 text-xs font-semibold text-zinc-950 hover:bg-emerald-400" onClick={() => setOpenKey(open ? "" : key)}>{open ? "Close cube" : "Compare on the cube and practice"}</button>}
                    <button type="button" className="text-xs text-emerald-300 hover:text-white border border-zinc-700 rounded px-2 py-1" onClick={() => void navigator.clipboard.writeText(o.alternativeSequence)}>Copy alternative</button>
                  </div>
                  {open && record && <F2lCaseViewer
                    key={key} record={record} startStep={o.startStep} endStep={o.endStep}
                    slot={{ kind: "coach", id: o.slotId }}
                    alternatives={[{ label: "Alternative from your history", moves: o.alternativeSequence.split(" "), frame: "raw" }]}
                  />}
                </>;
              })()}
              <p className="text-xs text-zinc-400">Cross and solved slots are preserved; the position of other pieces may change.</p>
            </div>)}
          </section>

          <section className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2"><h2 className="text-lg font-semibold">Detected F2L ranges</h2>
              <button type="button" className="rounded border border-zinc-700 px-3 py-1.5 text-xs hover:bg-zinc-800" onClick={() => setShowAll(v => !v)}>{showAll ? "Show less" : "Show all"}</button></div>
            <p className="text-xs text-zinc-400">Ambiguous ranges contain moves that cannot be confidently matched to a pair.</p>
            <div className="overflow-x-auto"><table className="w-full text-left text-xs md:text-sm">
              <thead className="text-zinc-400"><tr className="border-b border-zinc-800"><th className="py-2 pr-3">Solve</th><th className="py-2 pr-3">Slot</th><th className="py-2 pr-3">Move range</th><th className="py-2 pr-3">HTM</th><th className="py-2 pr-3">Status</th></tr></thead>
              <tbody>{(showAll ? report.attempts : report.attempts.slice(0, 20)).map((a: F2lAttempt, i) => <tr key={`${a.solveId}-${a.slotId}-${i}`} className="border-b border-zinc-800/70">
                <td className="py-2 pr-3 font-mono">{seconds(a.solveTimeMs)}</td><td className="py-2 pr-3 font-mono">{a.slotId}</td>
                <td className="py-2 pr-3 font-mono">{a.startStep + 1}–{a.endStep}</td><td className="py-2 pr-3 font-mono">{a.htm}</td>
                <td className="py-2 pr-3">{a.quality === "clean" ? <span className="text-emerald-300">Clean candidate</span> : <span className="text-amber-300" title={a.reason}>Ambiguous</span>}</td>
              </tr>)}</tbody>
            </table></div>
          </section>
          {!!report.errors.length && <details className="rounded-xl border border-zinc-800 bg-zinc-900 p-4 text-sm text-zinc-400"><summary className="cursor-pointer text-zinc-200">Skipped solves ({report.rejectedSolves}) — show reasons</summary><ul className="mt-3 list-disc list-inside space-y-1">{report.errors.map((e, i) => <li key={i}>{e}</li>)}</ul></details>}
        </div>
        </details>}
      </div>
    </main>
  );
}
