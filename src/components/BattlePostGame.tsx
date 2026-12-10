"use client";

import { useEffect, useMemo, useState } from "react";
import SolveReplayModal, { type BattleReplayComparison } from "@/components/SolveReplayModal";
import { BattleSyncReplay } from "@/components/BattleSyncReplay";
import { analyzeCfopSolve } from "@/lib/cfopAnalyzer";
import { isRotationMove } from "@/lib/cubeHelpers";
import { buildShareUrl, isShareSupported } from "@/lib/shareSolve";
import type { CfopAnalysis, MoveRecord, SolveRecord } from "@/types/solve";
import { formatDuration } from "@/lib/formatTime";

type Replay = { moves: string[]; timestampsMs: number[] | null };
type BattlePlayer = {
  id: string;
  name: string;
  finishedMs: number | null;
  dnf: boolean;
  moves: number;
  replay?: Replay | null;
};
type BattleRoom = {
  code: string;
  round: number;
  phase: string;
  scramble: string;
  players: BattlePlayer[];
};

function seconds(ms: number | null | undefined): string {
  return ms === null || ms === undefined ? "—" : formatDuration(ms);
}
function stage(ms: number | null | undefined, htm?: number | null) {
  return (
    <div className="space-y-0.5">
      <div className="font-mono tabular-nums text-zinc-100">{seconds(ms)}</div>
      {ms !== null && ms !== undefined && htm !== undefined && htm !== null && (
        <div className="text-[11px] text-zinc-400">{htm} HTM</div>
      )}
    </div>
  );
}

/**
 * Battle replays use the same SolveReplayModal as the solo solve history.
 * Do not duplicate TwistyPlayer timeline code here.
 */
function toBattleSolve(
  room: BattleRoom,
  player: BattlePlayer,
  cfop: CfopAnalysis | null | undefined
): { solve: SolveRecord; hasRecordedTimes: boolean } | null {
  const replay = player.replay;
  if (!replay?.moves?.length || !Array.isArray(replay.moves) ||
      replay.moves.some(move => typeof move !== "string")) return null;

  const hasRecordedTimes = Array.isArray(replay.timestampsMs) &&
    replay.timestampsMs.length === replay.moves.length &&
    replay.timestampsMs.every((t, i) =>
      Number.isFinite(t) && t >= 0 && (i === 0 || t >= replay.timestampsMs![i - 1])
    );

  // Older battle recordings might lack timestamps. Permit replay with an explicitly
  // synthetic timeline, but never claim that those are measured CFOP durations.
  const times = hasRecordedTimes
    ? replay.timestampsMs!
    : replay.moves.map((_, i) => (i + 1) * 180);
  const moves: MoveRecord[] = replay.moves.map((move, index) => ({
    index,
    move,
    timestampMs: times[index],
    deltaMs: index === 0 ? times[index] : times[index] - times[index - 1],
    isRotation: isRotationMove(move),
  }));
  const htmCount = moves.filter(m => !m.isRotation).length;
  const durationMs = Math.max(player.finishedMs ?? 0, times[times.length - 1] ?? 0, 1);
  const deltas = moves.slice(1).map(m => m.deltaMs);

  return {
    hasRecordedTimes,
    solve: {
      id: `battle-${room.code}-${room.round}-${player.id}`,
      createdAt: 0,
      scramble: room.scramble,
      durationMs,
      penalty: player.dnf ? "DNF" : "none",
      moves,
      htmCount,
      tps: Number((htmCount / (durationMs / 1000)).toFixed(2)),
      maxPauseMs: hasRecordedTimes && deltas.length ? Math.max(...deltas) : 0,
      pauseCount: hasRecordedTimes ? deltas.filter(d => d >= 500).length : 0,
      cfop: hasRecordedTimes ? cfop ?? undefined : undefined,
    },
  };
}

export function BattlePostGame({ room, meId }: { room: BattleRoom; meId: string }) {
  const [analysis, setAnalysis] = useState<Record<string, CfopAnalysis | null>>({});
  const [loading, setLoading] = useState(true);
  const [selectedId, setSelectedId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const run = async () => {
      const next: Record<string, CfopAnalysis | null> = {};
      for (const p of room.players) {
        const replay = p.replay;
        if (p.finishedMs === null || !replay || !Array.isArray(replay.timestampsMs) ||
            replay.timestampsMs.length !== replay.moves.length) {
          next[p.id] = null;
          continue;
        }
        const records: MoveRecord[] = replay.moves.map((move, index) => ({
          index, move, timestampMs: replay.timestampsMs![index],
          deltaMs: index === 0 ? replay.timestampsMs![index] : replay.timestampsMs![index] - replay.timestampsMs![index - 1],
          isRotation: isRotationMove(move),
        }));
        try {
          next[p.id] = (await analyzeCfopSolve(room.scramble, records, p.finishedMs)) ?? null;
        } catch { next[p.id] = null; }
      }
      if (!cancelled) { setAnalysis(next); setLoading(false); }
    };
    void run();
    return () => { cancelled = true; };
    // A round's verified solve data is immutable after entering 'finished'.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.code, room.round, room.phase]);

  const selectedReplay = useMemo(() => {
    const player = room.players.find(p => p.id === selectedId && p.replay?.moves?.length);
    return player ? toBattleSolve(room, player, analysis[player.id]) : null;
  }, [room, selectedId, analysis]);

  // Each player's solve as a serverless share link (the same /share page as "Copy share link").
  // Only solves with really recorded move times get one: a synthetic timeline would show fake analysis.
  const [shareUrls, setShareUrls] = useState<Record<string, string>>({});
  useEffect(() => {
    let cancelled = false;
    if (!isShareSupported()) return;
    const run = async () => {
      const next: Record<string, string> = {};
      for (const p of room.players) {
        const built = toBattleSolve(room, p, undefined);
        if (!built?.hasRecordedTimes) continue;
        try { next[p.id] = await buildShareUrl(built.solve, window.location.origin); } catch { /* no link for this player */ }
      }
      if (!cancelled) setShareUrls(next);
    };
    void run();
    return () => { cancelled = true; };
    // A finished round's data does not change.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [room.code, room.round, room.phase]);

  // Sidebar data only; the CFOP analyzer and replay controls stay unchanged.
  const battleComparison = useMemo<BattleReplayComparison>(() => ({
    round: room.round,
    players: [...room.players]
      .sort((a, b) => Number(b.id === meId) - Number(a.id === meId))
      .map(p => {
        const cfop = analysis[p.id];
        return {
          id: p.id,
          name: p.name,
          isSelf: p.id === meId,
          dnf: p.dnf,
          crossColor: cfop?.crossColor ?? null,
          crossType: cfop?.crossType ?? null,
          totalMs: p.finishedMs,
          crossMs: cfop?.cross?.durationMs ?? null,
          f2lMs: cfop?.f2lTotalMs ?? null,
          ollMs: cfop?.oll?.durationMs ?? null,
          pllMs: cfop?.pll?.durationMs ?? null,
        };
      }),
  }), [room.players, room.round, meId, analysis]);

  if (room.phase !== "finished") return null;
  return (
    <section className="rounded-2xl border border-zinc-800 bg-zinc-900/70 p-4 md:p-5 space-y-4">
      <header className="flex flex-wrap justify-between gap-2 items-center">
        <div>
          <h2 className="text-xl font-semibold">Post-race analysis</h2>
          <p className="text-xs text-zinc-400 mt-1">Both players&apos; Cross, F2L, OLL and PLL times · Same replay player as a solo solve</p>
        </div>
        <span className="text-xs text-zinc-400">Round {room.round}</span>
      </header>
      <BattleSyncReplay room={room} meId={meId} analysis={analysis} />
      <div className="overflow-x-auto rounded-xl border border-zinc-800">
        <table className="w-full min-w-[790px] text-left text-sm">
          <thead className="bg-zinc-800/80 text-zinc-300">
            <tr>
              <th className="p-3">Player</th><th className="p-3">Total</th>
              <th className="p-3">Cross</th><th className="p-3">F2L</th>
              <th className="p-3">OLL</th><th className="p-3">PLL</th>
              <th className="p-3">Replay</th>
            </tr>
          </thead>
          <tbody>
            {room.players.map(p => {
              const cfop = analysis[p.id];
              return (
                <tr key={p.id} className="border-t border-zinc-800">
                  <td className="p-3 font-semibold">
                    {p.name}{p.id === meId ? " (You)" : ""}
                    {cfop?.crossColor && <div className="text-xs font-normal text-zinc-400">{cfop.crossType} · {cfop.crossColor}</div>}
                  </td>
                  <td className="p-3 font-mono tabular-nums">{p.dnf ? "DNF" : seconds(p.finishedMs)}</td>
                  <td className="p-3">{stage(cfop?.cross?.durationMs, cfop?.cross?.htmCount)}</td>
                  <td className="p-3">{stage(cfop?.f2lTotalMs)}</td>
                  <td className="p-3">{stage(cfop?.oll?.durationMs, cfop?.oll?.htmCount)}</td>
                  <td className="p-3">{stage(cfop?.pll?.durationMs, cfop?.pll?.htmCount)}</td>
                  <td className="p-3">
                    {p.replay?.moves?.length ? (
                      <div className="flex flex-wrap items-center gap-2">
                        <button type="button" onClick={() => setSelectedId(selectedId === p.id ? null : p.id)}
                          className="rounded-lg border border-emerald-800 px-3 py-2 text-xs font-medium text-emerald-300 hover:bg-emerald-950/60">
                          {selectedId === p.id ? "Close" : p.id === meId ? "My replay" : "Watch opponent"}
                        </button>
                        {shareUrls[p.id] && (
                          <a href={shareUrls[p.id]} target="_blank" rel="noopener noreferrer"
                            title="Opens the full analysis and 3D replay of this solve in a new tab"
                            className="rounded-lg border border-zinc-700 px-3 py-2 text-xs font-medium text-zinc-200 hover:bg-zinc-800">
                            Full analysis ↗
                          </a>
                        )}
                      </div>
                    ) : <span className="text-xs text-zinc-400">None</span>}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-zinc-400">
        {loading ? "Computing CFOP times… " : ""}
        CFOP times are based on the client timestamps of the keyboard records; the total time is computed on the server.
        Network latency, rotations or unusual solving methods can affect the phase split. &quot;—&quot; marks unverifiable data.
      </p>
      {selectedReplay && !selectedReplay.hasRecordedTimes && (
        <p className="text-xs text-amber-300">The move times of this old race were not recorded. The replay is shown at a representative 180 ms/move.</p>
      )}
      {selectedReplay && (
        <SolveReplayModal
          key={selectedReplay.solve.id}
          solve={selectedReplay.solve}
          battleComparison={battleComparison}
          onClose={() => setSelectedId(null)}
        />
      )}
    </section>
  );
}
