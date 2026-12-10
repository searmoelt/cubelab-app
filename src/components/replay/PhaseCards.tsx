"use client";

import React from "react";
import type { CfopAnalysis, CfopStageMetric } from "@/types/solve";
import { PairingSkipChip, StageChip } from "./StageChips";
import type { findSkippedPairings } from "./timelineMarkers";

/** Clickable CFOP phase cards (Cross, F2L pairs/insertions, OLL, PLL, AUF). */
export function PhaseCards({ cfop, skippedPairings, isStageActive, jumpToStage }: {
  cfop: CfopAnalysis | undefined;
  skippedPairings: ReturnType<typeof findSkippedPairings>;
  isStageActive: (metric: CfopStageMetric | null | undefined) => boolean;
  jumpToStage: (metric: CfopStageMetric | null) => void;
}) {
  if (!cfop) return null;
  return (
    <div className="bg-zinc-950/70 border border-zinc-800/80 rounded-xl p-3 space-y-2">
      <div className="flex items-center justify-between text-[11px] text-zinc-400">
        <span className="font-semibold">
          CFOP Phase Analysis • Cross face: {cfop.crossColor}
        </span>
        <span className="text-zinc-400">Click a phase to jump to that time slice</span>
      </div>
      <div className="flex flex-wrap gap-2">
        <StageChip
          label={cfop.crossType || "Cross"}
          metric={cfop.cross}
          highlight
          isActive={isStageActive(cfop.cross)}
          onSelect={() => jumpToStage(cfop.cross)}
        />

        {cfop.f2lTimeline && cfop.f2lTimeline.length > 0 ? (
          cfop.f2lTimeline.map((ev, idx, events) => {
            const skip = skippedPairings.find(({ pair }) => pair.slotIdx === ev.slotIdx);
            // Show exactly one Skip chip before the first insertion for this slot.
            const hasEarlierEvent = events.slice(0, idx).some((prev) => prev.slotIdx === ev.slotIdx && prev.type === "insert");
            const hasPairEvent = events.some((prev) => prev.slotIdx === ev.slotIdx && prev.type === "pair");
            if (skip && ev.type === "pair") {
              const first = events.findIndex((prev) => prev.slotIdx === ev.slotIdx && prev.type === "pair");
              return first === idx ? <PairingSkipChip key={`skip-${ev.slotIdx}`} label={`Pair #${skip.number} (${ev.slotId})`} /> : null;
            }
            return (
              <React.Fragment key={`${ev.type}-${idx}`}>
                {skip && ev.type === "insert" && !hasEarlierEvent && !hasPairEvent && (
                  <PairingSkipChip label={`Pair #${skip.number} (${ev.slotId})`} />
                )}
                <StageChip
                  label={ev.label}
                  metric={ev.metric}
                  highlight={ev.type === "pair"}
                  isActive={isStageActive(ev.metric)}
                  isInsertion={ev.type === "insert"}
                  onSelect={() => jumpToStage(ev.metric)}
                />
              </React.Fragment>
            );
          })
        ) : cfop.f2lPairs && cfop.f2lPairs.length > 0 ? (
          cfop.f2lPairs.map((pair, idx) => {
            const pNum = idx + 1;
            if (pair.isXCross || pair.totalHtmCount === 0) {
              return (
                <StageChip
                  key={pNum}
                  label={`F2L Pair ${pNum}`}
                  metric={pair.insertion}
                  isActive={isStageActive(pair.insertion)}
                  onSelect={() => jumpToStage(pair.insertion)}
                />
              );
            }
            return (
              <React.Fragment key={pNum}>
                {skippedPairings.some(({ pair: skipped }) => skipped.slotIdx === pair.slotIdx) ? (
                  <PairingSkipChip label={`P${pNum} Pair`} />
                ) : (
                <StageChip
                  label={`P${pNum} Pair`}
                  metric={pair.pairing}
                  highlight={pNum === 1}
                  isActive={isStageActive(pair.pairing)}
                  onSelect={() => jumpToStage(pair.pairing)}
                />
                )}
                <StageChip
                  label={`P${pNum} Insert`}
                  metric={pair.insertion}
                  highlight={pNum === 1}
                  isActive={isStageActive(pair.insertion)}
                  onSelect={() => jumpToStage(pair.insertion)}
                />
              </React.Fragment>
            );
          })
        ) : null}

        <StageChip
          label="OLL"
          metric={cfop.oll}
          isActive={isStageActive(cfop.oll)}
          onSelect={() => jumpToStage(cfop.oll)}
        />
        <StageChip
          label="PLL"
          metric={cfop.pll}
          isActive={isStageActive(cfop.pll)}
          onSelect={() => jumpToStage(cfop.pll)}
        />
        {cfop.auf && (
          <StageChip
            label="AUF"
            metric={cfop.auf}
            isActive={isStageActive(cfop.auf)}
            onSelect={() => jumpToStage(cfop.auf ?? null)}
          />
        )}
      </div>
    </div>
  );
}
