"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { ChevronDown, Keyboard } from "lucide-react";
import { getKeyMap } from "@/lib/hotkeys";

/** Pages where the cube is driven by key presses. */
const KEYPAD_ROUTES = ["/", "/trainer", "/battle", "/coach/f2l"];

const ROWS: readonly (readonly string[])[] = [
  ["U", "R", "F", "D", "L", "B"],
  ["U'", "R'", "F'", "D'", "L'", "B'"],
  ["x", "y", "z", "x'", "y'", "z'"],
];

/**
 * Every page listens to `keydown` on window and maps `event.code` to a move through the user's hotkey map.
 * The on-screen keypad reuses exactly that path: it presses the key currently assigned to the move,
 * so it works on every page and follows custom hotkeys without any page-specific code.
 */
function pressKey(code: string) {
  window.dispatchEvent(new KeyboardEvent("keydown", { code, key: code, bubbles: true, cancelable: true }));
}

function pressMove(move: string) {
  const entry = Object.entries(getKeyMap()).find(([, m]) => m === move);
  if (entry) pressKey(entry[0]);
}

const BTN =
  "flex h-11 select-none items-center justify-center rounded-lg border border-zinc-800 bg-zinc-900 font-mono text-base font-semibold text-zinc-100 touch-manipulation active:bg-emerald-500/20 active:border-emerald-500/40";

/** Touch keypad for phones and small tablets (hidden from the `md` breakpoint up, where a keyboard is expected). */
export default function MoveKeypad() {
  const pathname = usePathname() || "/";
  const [open, setOpen] = useState(true);
  const [showRotations, setShowRotations] = useState(false);
  const [hasCube, setHasCube] = useState(false);

  // Only offer the keypad while a cube is actually on the page (e.g. not in the battle lobby).
  useEffect(() => {
    const check = () => setHasCube(document.querySelector("twisty-player") !== null);
    check();
    const observer = new MutationObserver(check);
    observer.observe(document.body, { childList: true, subtree: true });
    return () => observer.disconnect();
  }, [pathname]);

  if (!KEYPAD_ROUTES.some((r) => (r === "/" ? pathname === "/" : pathname.startsWith(r))) || !hasCube) return null;

  const down = (action: () => void) => (e: React.PointerEvent) => {
    e.preventDefault();
    action();
  };

  return (
    <>
      <div className="md:hidden" aria-hidden="true" style={{ height: 56 + (open ? (showRotations ? 3 : 2) * 50 : 0) }} />
      <div
        role="group"
        aria-label="Cube move keypad"
        className="fixed inset-x-0 bottom-0 z-30 border-t border-zinc-800 bg-zinc-950/95 px-3 pb-[max(0.5rem,env(safe-area-inset-bottom))] pt-1.5 backdrop-blur-md md:hidden"
      >
        <div className="flex items-center justify-between gap-2 pb-1.5">
          <button
            type="button"
            onClick={() => setOpen((o) => !o)}
            aria-expanded={open}
            className="flex h-8 items-center gap-1.5 rounded-lg px-2 text-xs font-medium text-zinc-300 touch-manipulation"
          >
            <Keyboard className="h-3.5 w-3.5 text-emerald-400" />
            Keypad
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "" : "-rotate-180"}`} />
          </button>
          <div className="flex gap-2">
            <button type="button" onClick={() => setShowRotations((r) => !r)} aria-pressed={showRotations} className="h-8 select-none rounded-lg border border-zinc-800 bg-zinc-900 px-3 font-mono text-xs font-medium text-zinc-200 touch-manipulation aria-pressed:border-emerald-500/40 aria-pressed:text-emerald-300">
              xyz
            </button>
            <button type="button" onPointerDown={down(() => pressKey("Space"))} className="h-8 select-none rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-xs font-medium text-zinc-200 touch-manipulation active:bg-emerald-500/20">
              Space
            </button>
            <button type="button" onPointerDown={down(() => pressKey("Escape"))} className="h-8 select-none rounded-lg border border-zinc-800 bg-zinc-900 px-3 text-xs font-medium text-zinc-200 touch-manipulation active:bg-red-500/20">
              Esc
            </button>
          </div>
        </div>
        {open && (
          <div className="grid grid-cols-6 gap-1.5">
            {(showRotations ? ROWS : ROWS.slice(0, 2)).flat().map((move) => (
              <button key={move} type="button" onPointerDown={down(() => pressMove(move))} className={BTN} aria-label={`Move ${move}`}>
                {move}
              </button>
            ))}
          </div>
        )}
      </div>
    </>
  );
}
