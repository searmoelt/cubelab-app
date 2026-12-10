"use client";

import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { RotateCcw, X } from "lucide-react";
import {
  DEFAULT_KEY_MAP, KEY_ROWS, MOVE_GROUPS, keyLabel, loadOverrides, mergeKeyMap, saveOverrides,
} from "@/lib/hotkeys";

// Left offsets (px) that mimic a real keyboard: the Q, A and Z rows are shifted by 1/2, 3/4 and 1 1/4 keys (key = 56px + 6px gap).
const ROW_OFFSETS = [0, 31, 46, 77];

type MoveKind = "face" | "wide" | "slice" | "rotation";
const KIND_STYLE: Record<MoveKind, { text: string; label: string }> = {
  face: { text: "text-zinc-100", label: "Face" },
  wide: { text: "text-sky-300", label: "Wide" },
  slice: { text: "text-purple-300", label: "Slice" },
  rotation: { text: "text-emerald-300", label: "Rotation" },
};
function moveKind(move: string): MoveKind {
  if (/^[xyz]/.test(move)) return "rotation";
  if (/^[MES]/.test(move)) return "slice";
  if (/^[a-z]/.test(move)) return "wide";
  return "face";
}

const FIXED_KEYS = [
  { key: "Space", job: "New scramble / next case" },
  { key: "Esc", job: "DNF / retry the case" },
  { key: "Backspace", job: "Undo a move in F2L practice" },
];

/** Shows which key performs which move and lets the user change the assignments. Changes apply immediately. */
export default function HotkeysDialog({ onClose }: { onClose: () => void }) {
  const [overrides, setOverrides] = useState<Record<string, string>>(() => loadOverrides());
  const [selected, setSelected] = useState<string | null>(null);
  const closeRef = useRef<HTMLButtonElement>(null);

  const map = mergeKeyMap(overrides);
  const changedCount = Object.keys(overrides).filter((code) => (DEFAULT_KEY_MAP[code] ?? "") !== overrides[code]).length;

  useEffect(() => { closeRef.current?.focus(); }, []);

  const update = (next: Record<string, string>) => { setOverrides(next); saveOverrides(next); };
  const assign = (code: string, move: string) => update({ ...overrides, [code]: move });
  const resetKey = (code: string) => {
    const next = { ...overrides };
    delete next[code];
    update(next);
  };

  // Rendered in <body>: the sticky navbar's backdrop-filter would otherwise trap a fixed overlay inside the header.
  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-black/80 p-4 backdrop-blur-sm"
      role="dialog" aria-modal="true" aria-label="Hotkeys"
      onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
      // Keep key presses inside the dialog so they never turn the cube behind it.
      onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Escape") onClose(); }}
    >
      <div className="my-auto w-full max-w-3xl space-y-4 rounded-2xl border border-zinc-800 bg-zinc-900 p-4 shadow-2xl md:p-6">
        <div className="flex items-start justify-between gap-3 border-b border-zinc-800 pb-3">
          <div>
            <h2 className="flex items-center gap-2 text-lg font-bold text-white">
              Hotkeys
              {changedCount > 0 && <span className="rounded-full border border-amber-500/40 bg-amber-500/10 px-2 py-0.5 text-[10px] font-medium text-amber-300">{changedCount} changed</span>}
            </h2>
            <p className="mt-1 text-xs text-zinc-400">
              Each key shows the move it performs. Click a key to change it. Changes apply instantly to the Timer, Trainer, F2L practice and 1v1 Battle.
            </p>
          </div>
          <button ref={closeRef} type="button" onClick={onClose} aria-label="Close"
            className="cursor-pointer rounded-lg bg-zinc-800 p-2 text-zinc-300 hover:bg-zinc-700"><X className="h-5 w-5" /></button>
        </div>

        <div className="overflow-x-auto pb-1">
          <div className="mx-auto w-max space-y-1.5" role="group" aria-label="Keyboard">
            {KEY_ROWS.map((row, rowIdx) => (
              <div key={rowIdx} className="flex gap-1.5" style={{ marginLeft: ROW_OFFSETS[rowIdx] }}>
                {row.map((code) => {
                  const move = map[code];
                  const changed = (DEFAULT_KEY_MAP[code] ?? "") !== (move ?? "");
                  const active = selected === code;
                  return (
                    <button key={code} type="button" aria-pressed={active}
                      aria-label={`Key ${keyLabel(code)}: ${move ?? "not assigned"}`}
                      onClick={() => setSelected(active ? null : code)}
                      className={`flex h-14 w-14 cursor-pointer flex-col items-center justify-center rounded-lg border text-center transition focus-visible:outline-2 focus-visible:outline-emerald-400 ${
                        active ? "border-emerald-400 bg-emerald-500/20"
                          : changed ? "border-amber-500/50 bg-amber-500/10 hover:bg-amber-500/20"
                          : move ? "border-zinc-700 bg-zinc-950 hover:bg-zinc-800"
                          : "border-zinc-800 bg-zinc-950/40 hover:bg-zinc-900"}`}>
                      <span className="text-[10px] leading-none text-zinc-400">{keyLabel(code)}</span>
                      <span className={`mt-1 font-mono text-base font-bold leading-none ${move ? KIND_STYLE[moveKind(move)].text : "text-zinc-700"}`}>{move ?? "—"}</span>
                    </button>
                  );
                })}
              </div>
            ))}
          </div>
        </div>

        <ul className="flex flex-wrap justify-center gap-x-4 gap-y-1 text-[11px] text-zinc-400" aria-label="Legend">
          {(Object.keys(KIND_STYLE) as MoveKind[]).map((k) => (
            <li key={k} className="flex items-center gap-1.5"><span className={`font-mono font-bold ${KIND_STYLE[k].text}`}>●</span>{KIND_STYLE[k].label}</li>
          ))}
          <li className="flex items-center gap-1.5"><span className="inline-block h-2.5 w-2.5 rounded-sm border border-amber-500/60 bg-amber-500/20" />Changed</li>
        </ul>

        <div className="min-h-[64px] rounded-xl border border-zinc-800 bg-zinc-950 p-3">
          {selected ? (
            <div className="flex flex-wrap items-center gap-3 text-sm">
              <span className="text-zinc-300">Key <kbd className="rounded border border-zinc-700 bg-zinc-900 px-1.5 py-0.5 font-mono text-xs text-zinc-100">{keyLabel(selected)}</kbd> performs</span>
              <select aria-label={`Move for key ${keyLabel(selected)}`} value={map[selected] ?? ""} onChange={(e) => assign(selected, e.target.value)}
                className="rounded-lg border border-zinc-700 bg-zinc-900 px-3 py-1.5 font-mono text-sm text-white">
                <option value="">— nothing —</option>
                {MOVE_GROUPS.map((g) => (
                  <optgroup key={g.label} label={g.label}>
                    {g.moves.map((m) => <option key={m} value={m}>{m}</option>)}
                  </optgroup>
                ))}
              </select>
              <button type="button" onClick={() => resetKey(selected)} disabled={(DEFAULT_KEY_MAP[selected] ?? "") === (map[selected] ?? "")}
                className="cursor-pointer rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800 disabled:cursor-default disabled:opacity-40">
                Default: {DEFAULT_KEY_MAP[selected] ?? "nothing"}
              </button>
            </div>
          ) : (
            <p className="text-xs text-zinc-400">Select a key above to change its move. Amber keys differ from the defaults.</p>
          )}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-zinc-800 pt-3">
          <ul className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-400" aria-label="Fixed keys">
            {FIXED_KEYS.map((f) => (
              <li key={f.key}><kbd className="rounded border border-zinc-700 bg-zinc-950 px-1.5 py-0.5 font-mono text-[10px] text-zinc-200">{f.key}</kbd> {f.job}</li>
            ))}
          </ul>
          <button type="button" onClick={() => { setSelected(null); update({}); }} disabled={changedCount === 0}
            className="flex cursor-pointer items-center gap-1.5 rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800 disabled:cursor-default disabled:opacity-40">
            <RotateCcw className="h-3.5 w-3.5" /> Reset all to defaults
          </button>
        </div>
        <p className="text-[10px] leading-4 text-zinc-400">Keys are physical positions (QWERTY), so they work with any keyboard layout. Your choices are saved in this browser.</p>
      </div>
    </div>,
    document.body,
  );
}
