"use client";
import { formatDuration } from "@/lib/formatTime";

/** Optional Battle-only panel. Ordinary solo replay passes no comparison. */
export interface BattleReplayComparison {
  round: number;
  players: Array<{
    id: string;
    name: string;
    isSelf: boolean;
    dnf: boolean;
    crossColor: string | null;
    crossType: string | null;
    totalMs: number | null;
    crossMs: number | null;
    f2lMs: number | null;
    ollMs: number | null;
    pllMs: number | null;
  }>;
}

export function BattleStageComparison({ comparison }: { comparison: BattleReplayComparison }) {
  const self = comparison.players.find((p) => p.isSelf);
  const rival = comparison.players.find((p) => !p.isSelf);
  const validTime = (ms: number | null | undefined): ms is number =>
    typeof ms === "number" && Number.isFinite(ms) && ms >= 0;
  const seconds = (ms: number) => formatDuration(ms);
  const stages = [
    { label: "Cross", key: "crossMs" },
    { label: "F2L", key: "f2lMs" },
    { label: "OLL", key: "ollMs" },
    { label: "PLL", key: "pllMs" },
  ] as const;

  const totalDelta = self && rival && !self.dnf && !rival.dnf &&
    validTime(self.totalMs) && validTime(rival.totalMs)
    ? self.totalMs - rival.totalMs : null;
  const result = totalDelta !== null
    ? totalDelta === 0 ? "Draw" : totalDelta < 0 ? "You won" : "Opponent won"
    : self && rival
      ? self.dnf && rival.dnf ? "Both players DNF"
        : self.dnf && validTime(rival.totalMs) ? "Opponent won"
        : rival.dnf && validTime(self.totalMs) ? "You won" : "No result"
      : "No opponent data";
  const resultColor = result === "You won" ? "text-emerald-300"
    : result === "Opponent won" ? "text-sky-300" : "text-zinc-300";

  return (
    <div className="flex flex-col gap-3 lg:flex-1">
      <div className="rounded-lg border border-zinc-800 bg-zinc-900/80 p-3">
        <p className="text-[10px] text-zinc-400">Race result</p>
        <p className={`mt-1 text-sm font-semibold ${resultColor}`}>{result}</p>
        {totalDelta !== null && (
          <div className="mt-1 flex items-baseline gap-2">
            <span className="font-mono text-lg font-bold tabular-nums text-zinc-100">{seconds(Math.abs(totalDelta))}</span>
            <span className="text-[10px] text-zinc-400">time difference</span>
          </div>
        )}
      </div>
      <div className="flex flex-col gap-2 lg:flex-1">
        <div className="flex items-center justify-between gap-1">
          <h4 className="text-xs font-semibold text-zinc-200">Phase differences</h4>
          <span className="text-[9px] text-zinc-400">Shorter = faster</span>
        </div>
        <div className="flex flex-wrap gap-3 text-[10px] text-zinc-400">
          <span className="flex items-center gap-1.5"><span className="h-1.5 w-3 rounded-full bg-emerald-400" />You</span>
          <span className="flex items-center gap-1.5"><span className="h-1.5 w-3 rounded-full bg-sky-400" />Opponent</span>
        </div>
        <div className="grid grid-cols-1 gap-2 lg:flex lg:flex-1 lg:flex-col lg:justify-between">
          {stages.map(({ label, key }) => {
            const a = self?.[key];
            const b = rival?.[key];
            const comparable = validTime(a) && validTime(b);
            const scale = Math.max(validTime(a) ? a : 0, validTime(b) ? b : 0, 1);
            const delta = comparable ? a - b : null;
            const difference = delta === null ? "—" : delta === 0 ? "Equal" : `${seconds(Math.abs(delta))} ${delta < 0 ? "faster" : "slower"}`;
            return (
              <div key={key} className="rounded-lg border border-zinc-800 bg-zinc-900/70 p-2.5 lg:flex-1 lg:flex lg:flex-col lg:justify-center">
                <div className="mb-2 flex items-center justify-between gap-1">
                  <span className="text-xs font-medium text-zinc-200">{label}</span>
                  <span className={`text-[10px] font-mono tabular-nums ${delta === null || delta === 0 ? "text-zinc-400" : delta < 0 ? "text-emerald-300" : "text-sky-300"}`}>{difference}</span>
                </div>
                {([{ name: "You", time: a, color: "bg-emerald-400" }, { name: "Opponent", time: b, color: "bg-sky-400" }] as const).map(({ name, time, color }) => (
                  <div key={name} className="flex items-center gap-2 py-0.5">
                    <div className="h-1.5 min-w-0 flex-1 overflow-hidden rounded-full bg-zinc-800" role="img" aria-label={`${label} ${name}: ${validTime(time) ? seconds(time) : "no data"}`}>
                      {validTime(time) && <div className={`h-full rounded-full ${color}`} style={{ width: `${time / scale * 100}%` }} />}
                    </div>
                    <span className="w-12 shrink-0 text-right font-mono text-[10px] tabular-nums text-zinc-300">{validTime(time) ? seconds(time) : "—"}</span>
                  </div>
                ))}
              </div>
            );
          })}
        </div>
        <p className="text-[10px] leading-4 text-zinc-400">Differences are shown relative to your times.</p>
      </div>
    </div>
  );
}
