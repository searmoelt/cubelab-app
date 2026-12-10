"use client";

import { useEffect, useRef, useState } from "react";
import { F2lCompare } from "@/components/F2lCompare";
import { F2lPractice } from "@/components/F2lPractice";
import { coachSlotId } from "@/lib/autoF2lCoach";
import { buildCaseSetup, normalizedMovesToRaw } from "@/lib/f2lCase";
import type { CaseSetup } from "@/lib/f2lCase";
import type { SolveRecord } from "@/types/solve";

export interface CaseAlternative {
  label: string;
  moves: string[];
  /** "raw": verified in the user's keyboard frame (Auto F2L). "normalized": in the analysis frame (F2L Lab). */
  frame: "raw" | "normalized";
}
export type SlotRef = { kind: "lab" | "coach"; id: string };

type Loaded = { setup: CaseSetup; own: string[]; alts: Array<{ label: string; moves: string[] } | null> };

/**
 * Shows an F2L case on the cube: the user's own moves and the chosen alternative side by side; it also
 * opens keyboard practice with "Practice this case". You give the solve (record) and the start/end step, it sets up the rest.
 */
export function F2lCaseViewer({
  record, startStep, endStep, slot, alternatives,
}: {
  record: SolveRecord;
  startStep: number;
  endStep: number;
  slot: SlotRef;
  alternatives: CaseAlternative[];
}) {
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState("");
  const [index, setIndex] = useState(0);
  const [practice, setPractice] = useState(false);
  const altsRef = useRef(alternatives);
  useEffect(() => { altsRef.current = alternatives; });
  const altKey = JSON.stringify(alternatives);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const match = slot.kind === "lab"
          ? (s: { slotId: string }) => s.slotId === slot.id
          : (s: { sideFaces: readonly ("U" | "D" | "L" | "R" | "F" | "B")[] }) => coachSlotId(s.sideFaces) === slot.id;
        const setup = await buildCaseSetup(record, startStep, match);
        const own = record.moves.slice(startStep, endStep).map((m) => m.move);
        const alts = altsRef.current.map((alt) => {
          const moves = alt.frame === "raw" ? alt.moves : normalizedMovesToRaw(setup.rawStart, alt.moves);
          return moves ? { label: alt.label, moves } : null;
        });
        if (active) { setLoaded({ setup, own, alts }); setError(""); setIndex(0); }
      } catch (e) {
        if (active) { setLoaded(null); setError(e instanceof Error ? e.message : "The case could not be set up on the cube."); }
      }
    })();
    return () => { active = false; };
  }, [record, startStep, endStep, slot.kind, slot.id, altKey]);

  if (error) return <p role="alert" className="rounded-lg bg-red-950/30 p-3 text-sm text-red-300">{error}</p>;
  if (!loaded) return <p className="text-sm text-zinc-400" role="status">Setting up the case on the cube…</p>;

  const current = loaded.alts[index] ?? null;
  const unavailable = loaded.alts.length > 0 && loaded.alts.every((a) => a === null);

  return (
    <div className="space-y-3">
      {loaded.alts.length > 1 && (
        <div className="flex flex-wrap gap-2" role="tablist" aria-label="Alternatives">
          {loaded.alts.map((alt, i) => (
            <button
              key={i} type="button" role="tab" aria-selected={i === index} disabled={!alt}
              onClick={() => setIndex(i)}
              className={`cursor-pointer rounded-lg border px-3 py-1.5 text-xs disabled:opacity-40 ${i === index ? "border-emerald-500 bg-emerald-500/10 text-emerald-300" : "border-zinc-700 text-zinc-300 hover:bg-zinc-800"}`}
            >
              {alt ? `${alt.label} · ${alt.moves.filter((m) => !/^[xyz]/.test(m)).length} HTM` : `Alternative ${i + 1} (could not be shown)`}
            </button>
          ))}
        </div>
      )}
      {unavailable && <p className="text-xs text-amber-300">The alternative could not be converted to this cube orientation; only your own moves are shown.</p>}
      <F2lCompare
        key={`${index}-${current?.moves.join(" ") ?? ""}`}
        setup={loaded.setup}
        ownMoves={loaded.own}
        altMoves={current?.moves ?? null}
        altLabel={current?.label ?? "Alternative"}
      />
      {current && (
        <button type="button" onClick={() => setPractice(true)} className="cursor-pointer rounded-lg border border-emerald-700 px-4 py-2 text-sm font-semibold text-emerald-300 hover:bg-emerald-950/60">
          Practice this case (5 reps)
        </button>
      )}
      {practice && current && (
        <F2lPractice setup={loaded.setup} algorithm={current.moves} title={`${slot.id} · ${current.label}`} onClose={() => setPractice(false)} />
      )}
    </div>
  );
}
