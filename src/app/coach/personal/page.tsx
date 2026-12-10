"use client";

import { useEffect, useMemo, useState } from "react";
import type { SolveRecord } from "@/types/solve";
import { SharedSolveBanner } from "@/components/SharedSolveBanner";
import { readSolveSource } from "@/lib/solveSource";
import { recognizeLastLayerBatch, type LastLayerSolveResult } from "@/lib/lastLayerRecognition";
import { loadTrainerCases, readTrainerAttempts } from "@/lib/ollPllTrainer";
import {
  analyzePersonalCoach, type PersonalCoachReport, type PersonalCoachFinding,
} from "@/lib/personalCoachEngine";
import { formatDuration } from "@/lib/formatTime";

const sec = (ms: number | null): string => ms === null ? "—" : formatDuration(ms);

function findingLabel(finding: PersonalCoachFinding): string {
  return finding.evidence === "repeated" ? "Repeated finding" :
    finding.evidence === "single" ? "Single observation" : "Limited sample";
}

export default function PersonalCoachPage() {
  const [limit, setLimit] = useState(30);
  const [report, setReport] = useState<PersonalCoachReport | null>(null);
  const [solves, setSolves] = useState<LastLayerSolveResult[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [shared, setShared] = useState(false);

  useEffect(() => {
    let cancelled = false;
    async function run() {
      setLoading(true);
      setError(null);
      try {
        const source = await readSolveSource();
        if (!cancelled) setShared(source.shared);
        const raw: unknown = JSON.parse(source.raw || "[]");
        if (!Array.isArray(raw)) throw new Error("The solve data is not in the expected array format.");
        const valid = raw.filter((v): v is SolveRecord =>
          !!v && typeof v === "object" && typeof v.id === "string" &&
          typeof v.scramble === "string" && Array.isArray(v.moves) &&
          typeof v.durationMs === "number" && typeof v.createdAt === "number" &&
          v.penalty !== "DNF",
        );
        valid.sort((a, b) => b.createdAt - a.createdAt);
        const selected = valid.slice(0, limit);
        const [cases, recognized] = await Promise.all([
          loadTrainerCases(), recognizeLastLayerBatch(selected),
        ]);
        const result = analyzePersonalCoach(recognized, source.shared ? [] : readTrainerAttempts(), cases);
        if (!cancelled) {
          setReport(result);
          setSolves(recognized);
        }
      } catch (e) {
        if (!cancelled) {
          setReport(null);
          setSolves([]);
          setError(e instanceof Error ? e.message : "Unknown analysis error");
        }
      } finally {
        if (!cancelled) setLoading(false);
      }
    }
    void run();
    return () => { cancelled = true; };
  }, [limit]);

  const solveTimes = useMemo(() => new Map(solves.map((s) => [s.solveId, sec(s.durationMs)])), [solves]);

  return (
    <main className="mx-auto max-w-6xl min-h-[calc(100dvh-6rem)] bg-zinc-950 text-zinc-100 p-4 md:p-6">
      <div className="mb-4"><SharedSolveBanner shared={shared} /></div>
      <header className="border-b border-zinc-800 pb-4">
        <h1 className="text-2xl md:text-3xl font-semibold tracking-tight">Personal <span className="text-emerald-400">OLL / PLL</span></h1>
        <p className="mt-1 text-sm text-zinc-400">Compare your real solve performance with your Trainer history.</p>
      </header>
      <div className="mt-5 flex flex-wrap items-center gap-3 text-sm">
        <label htmlFor="coach-limit">Most recent solves to review</label>
        <select id="coach-limit" value={limit} onChange={(e: { target: { value: string } }) => setLimit(Number(e.target.value))}
          className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-2">
          {[10, 30, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
        </select>
        {loading && <span className="text-zinc-400">Analyzing...</span>}
      </div>
      {error && <p className="mt-4 rounded border border-rose-700 bg-rose-950/30 p-3 text-sm text-rose-200">{error}</p>}

      {report && !loading && <>
        <section className="mt-5 grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[
            ["Solves reviewed", report.analyzedSolves],
            ["OLL recognized", report.recognizedOll],
            ["PLL recognized", report.recognizedPll],
            ["Trainer attempts", report.trainerAttempts],
          ].map(([label, value]) => (
            <div key={label} className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-3">
              <div className="text-xs text-zinc-400">{label}</div>
              <div className="mt-1 text-xl font-mono font-semibold tabular-nums">{value}</div>
            </div>
          ))}
        </section>

        <section className="mt-6">
          <h2 className="text-lg font-semibold">Priority practice suggestions</h2>

          {report.topFindings.length === 0 ? (
            <div className="mt-3 rounded-xl border border-zinc-700 p-4 text-sm text-zinc-300">
              There is no clear practice priority yet. Suggestions update with more solves and Trainer attempts.
            </div>
          ) : (
            <div className="mt-3 grid gap-3 lg:grid-cols-3">
              {report.topFindings.map((finding) => (
                <article key={finding.id} className="rounded-xl border border-zinc-800 bg-zinc-900/70 p-4">
                  <div className="text-xs text-emerald-400">{finding.mode} · {findingLabel(finding)}</div>
                  <h3 className="mt-2 font-semibold">{finding.title}</h3>
                  <p className="mt-2 text-sm text-zinc-300">{finding.description}</p>
                  <p className="mt-3 text-sm text-emerald-300">{finding.suggestion}</p>
                  {finding.exampleSolveIds.length > 0 && (
                    <p className="mt-3 text-xs text-zinc-400">
                      Related solve times: {finding.exampleSolveIds.map((id) => solveTimes.get(id) ?? "?").join(", ")}
                    </p>
                  )}
                </article>
              ))}
            </div>
          )}
        </section>

        <section className="mt-7">
          <h2 className="text-lg font-semibold">Real solve + Trainer comparison per case</h2>
          <p className="mt-1 text-xs text-zinc-400">
            Phase time also includes transitions and waits. Move time is between the first and last move; it is measured under different conditions than the Trainer.
          </p>
          <div className="mt-3 overflow-x-auto rounded-xl border border-zinc-800 bg-zinc-900/70">
            <table className="w-full min-w-[790px] border-collapse text-left text-xs sm:text-sm">
              <thead className="bg-zinc-800 text-zinc-300"><tr>
                {[
                  "Case", "Normal solves", "Phase med.", "Move med.",
                  "HTM med.", "Sample HTM", "Trainer attempts", "Trainer med.", "High HTM",
                ].map((text) => <th key={text} className="px-3 py-3 font-medium">{text}</th>)}
              </tr></thead>
              <tbody>
                {report.caseSummaries.map((item) => (
                  <tr key={`${item.mode}:${item.caseId}`} className="border-t border-zinc-800">
                    <td className="px-3 py-2"><span className="text-emerald-300">{item.caseName}</span><div className="text-xs text-zinc-400">{item.mode}</div></td>
                    <td className="px-3 py-2 tabular-nums">{item.normalCount}</td>
                    <td className="px-3 py-2 tabular-nums">{sec(item.normalMedianPhaseMs)}</td>
                    <td className="px-3 py-2 tabular-nums">{sec(item.normalMedianMoveSpanMs)}</td>
                    <td className="px-3 py-2 tabular-nums">{item.normalMedianHtm ?? "—"}</td>
                    <td className="px-3 py-2 tabular-nums">{item.referenceHtm ?? "—"}</td>
                    <td className="px-3 py-2 tabular-nums">{item.trainerCount}</td>
                    <td className="px-3 py-2 tabular-nums">{sec(item.trainerMedianMs)}</td>
                    <td className="px-3 py-2 tabular-nums">{item.unusuallyLongMoveSolves}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {report.caseSummaries.length === 0 && <p className="mt-3 text-sm text-zinc-400">No matching OLL/PLL record was found.</p>}
        </section>

        <p className="mt-6 border-t border-zinc-800 pt-4 text-xs text-zinc-400">
          Sample HTM is the move count of the catalog algorithm; it is not a measure of the optimal solution.
          Skip: OLL {report.skippedOll}, PLL {report.skippedPll}.
        </p>
      </>}
    </main>
  );
}
