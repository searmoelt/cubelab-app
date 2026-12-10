"use client";

import React from "react";
import { BattleStageComparison, type BattleReplayComparison } from "./BattleStageComparison";
import { formatDuration } from "@/lib/formatTime";

/** Left-hand 1v1 comparison panel of the replay modal (Battle only). */
export function BattleSidebar({ battleComparison }: { battleComparison: BattleReplayComparison }) {
  return (
      <aside aria-label="1v1 phase comparison" className="flex flex-col gap-3 rounded-xl border border-zinc-700 bg-zinc-950/95 p-3 mb-4 lg:mb-0 lg:absolute lg:left-4 lg:top-4 lg:bottom-4 lg:w-[236px] lg:overflow-y-auto">
        <div className="flex items-center justify-between gap-2">
          <span className="text-sm font-bold text-zinc-100">1v1 Comparison</span>
          <span className="text-[10px] text-zinc-400">Round {battleComparison.round}</span>
        </div>
        <div className="grid grid-cols-[68px_repeat(2,minmax(0,1fr))] gap-x-1.5 gap-y-2 items-center text-[11px] leading-4">
          <span className="text-zinc-400">Player</span>
          {battleComparison.players.map((p) => (
            <span key={p.id} title={p.name} className={`min-w-0 truncate font-semibold ${p.isSelf ? "text-emerald-300" : "text-sky-300"}`}>
              {p.isSelf ? "You" : "Opponent"}
            </span>
          ))}
          <span className="text-zinc-400">Name</span>
          {battleComparison.players.map((p) => <span key={p.id} title={p.name} className="min-w-0 truncate text-zinc-300">{p.name}</span>)}
          <span className="text-zinc-400">Cross color</span>
          {battleComparison.players.map((p) => (
            <span key={p.id} className="text-zinc-200 break-words" title={p.crossType ?? ""}>{p.crossColor ?? "—"}</span>
          ))}
          {(["Total", "Cross", "F2L", "OLL", "PLL"] as const).map((label) => {
            const key = ({ Total: "totalMs", Cross: "crossMs", F2L: "f2lMs", OLL: "ollMs", PLL: "pllMs" } as const)[label];
            return (
              <React.Fragment key={label}>
                <span className="text-zinc-400">{label}</span>
                {battleComparison.players.map((p) => (
                  <span key={p.id} className="font-mono tabular-nums text-zinc-100">
                    {label === "Total" && p.dnf ? "DNF" : p[key] == null ? "—" : formatDuration(p[key]!)}
                  </span>
                ))}
              </React.Fragment>
            );
          })}
        </div>
        <BattleStageComparison comparison={battleComparison} />
        <p className="mt-auto pt-3 border-t border-zinc-800 text-[10px] leading-4 text-zinc-400">
          Phase times come from the recorded moves; the total time comes from the server. “—” marks unverifiable data.
        </p>
      </aside>
  );
}
