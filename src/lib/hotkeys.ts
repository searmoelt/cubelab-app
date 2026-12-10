// Keyboard shortcuts: the default csTimer-style map plus the user's own overrides (stored in localStorage).
// Keys are physical positions (KeyboardEvent.code), so they work with any keyboard layout.

// csTimer map by physical key position (KeyboardEvent.code)
export const DEFAULT_KEY_MAP: Readonly<Record<string, string>> = {
  // Number row
  Digit5: "M",
  Digit6: "M",

  // QWERTY row
  KeyQ: "z'",
  KeyW: "B",
  KeyE: "L'",
  KeyR: "l'", // Lw'
  KeyT: "x",
  KeyY: "x",
  KeyU: "r",  // Rw
  KeyI: "R",  // physical I-position key (layout-independent)
  KeyO: "B'",
  KeyP: "z",

  // ASDF row
  KeyA: "y'",
  KeyS: "D",
  KeyD: "L",
  KeyF: "U'",
  KeyG: "F'",
  KeyH: "F",
  KeyJ: "U",
  KeyK: "R'",
  KeyL: "D'",
  Semicolon: "y", // physical semicolon key (layout-independent)

  // ZXCV row (bottom-left Z <-> X and bottom-right . <-> / swapped)
  KeyZ: "M'",      // Z -> M'
  KeyX: "d",       // X -> Dw
  KeyC: "u'",      // C -> Uw'
  KeyV: "l",       // V -> Lw
  KeyB: "x'",
  KeyN: "x'",
  KeyM: "r'",      // M -> Rw'
  Comma: "u",      // physical comma key (layout-independent) -> Uw
  Period: "d'",    // physical period key (layout-independent) -> Dw'
  Slash: "M'",     // physical slash key (layout-independent) -> M'
};

export const HOTKEYS_STORAGE_KEY = "cubelab_hotkeys_v1";
const CHANGE_EVENT = "cubelab-hotkeys-changed";

/** Physical keys that can be assigned a move (Space, Escape and Backspace keep fixed jobs). */
export const KEY_ROWS: readonly (readonly string[])[] = [
  ["Digit1", "Digit2", "Digit3", "Digit4", "Digit5", "Digit6", "Digit7", "Digit8", "Digit9", "Digit0"],
  ["KeyQ", "KeyW", "KeyE", "KeyR", "KeyT", "KeyY", "KeyU", "KeyI", "KeyO", "KeyP"],
  ["KeyA", "KeyS", "KeyD", "KeyF", "KeyG", "KeyH", "KeyJ", "KeyK", "KeyL", "Semicolon"],
  ["KeyZ", "KeyX", "KeyC", "KeyV", "KeyB", "KeyN", "KeyM", "Comma", "Period", "Slash"],
];

const SYMBOL_KEYS: Record<string, string> = { Semicolon: ";", Comma: ",", Period: ".", Slash: "/" };

/** Human-readable label of a physical key, e.g. "KeyQ" -> "Q", "Digit5" -> "5". */
export function keyLabel(code: string): string {
  if (SYMBOL_KEYS[code]) return SYMBOL_KEYS[code];
  return code.replace(/^Key/, "").replace(/^Digit/, "");
}

const SUFFIXES = ["", "'", "2"] as const;
/** Moves that can be assigned, grouped for the picker. */
export const MOVE_GROUPS: readonly { label: string; moves: string[] }[] = [
  { label: "Faces", moves: ["U", "D", "R", "L", "F", "B"].flatMap((f) => SUFFIXES.map((s) => f + s)) },
  { label: "Wide moves", moves: ["u", "d", "r", "l", "f", "b"].flatMap((f) => SUFFIXES.map((s) => f + s)) },
  { label: "Slices", moves: ["M", "E", "S"].flatMap((f) => SUFFIXES.map((s) => f + s)) },
  { label: "Rotations", moves: ["x", "y", "z"].flatMap((f) => SUFFIXES.map((s) => f + s)) },
];
const ALLOWED_MOVES = new Set(MOVE_GROUPS.flatMap((g) => g.moves));
const ASSIGNABLE_CODES = new Set(KEY_ROWS.flat());

/** Overrides: code -> move, or "" when the user cleared the key. Invalid entries are dropped. */
export function sanitizeOverrides(raw: unknown): Record<string, string> {
  const out: Record<string, string> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [code, move] of Object.entries(raw as Record<string, unknown>)) {
    if (!ASSIGNABLE_CODES.has(code) || typeof move !== "string") continue;
    if (move === "" || ALLOWED_MOVES.has(move)) out[code] = move;
  }
  return out;
}

/** Applies overrides on top of the defaults. An empty move removes the key. */
export function mergeKeyMap(overrides: Record<string, string>): Record<string, string> {
  const map: Record<string, string> = { ...DEFAULT_KEY_MAP };
  for (const [code, move] of Object.entries(overrides)) {
    if (move === "") delete map[code];
    else map[code] = move;
  }
  return map;
}

export function loadOverrides(storage: Pick<Storage, "getItem"> | null = typeof localStorage === "undefined" ? null : localStorage): Record<string, string> {
  try {
    const raw = storage?.getItem(HOTKEYS_STORAGE_KEY);
    return raw ? sanitizeOverrides(JSON.parse(raw)) : {};
  } catch {
    return {};
  }
}

let cachedMap: Record<string, string> | null = null;

/** The active key map (defaults + user overrides). Read it at key-press time so changes apply immediately. */
export function getKeyMap(): Record<string, string> {
  if (!cachedMap) cachedMap = mergeKeyMap(loadOverrides());
  return cachedMap;
}

if (typeof window !== "undefined") {
  // Changes made in another tab.
  window.addEventListener("storage", (e) => { if (e.key === HOTKEYS_STORAGE_KEY) cachedMap = null; });
}

/** Saves the overrides (only differences from the defaults are stored) and applies them immediately. */
export function saveOverrides(overrides: Record<string, string>): void {
  const clean = sanitizeOverrides(overrides);
  const diff: Record<string, string> = {};
  for (const [code, move] of Object.entries(clean)) {
    if ((DEFAULT_KEY_MAP[code] ?? "") !== move) diff[code] = move;
  }
  try {
    if (Object.keys(diff).length === 0) localStorage.removeItem(HOTKEYS_STORAGE_KEY);
    else localStorage.setItem(HOTKEYS_STORAGE_KEY, JSON.stringify(diff));
  } catch {
    // Storage unavailable: the change still applies for this page view.
  }
  cachedMap = mergeKeyMap(diff);
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

export const HOTKEYS_CHANGE_EVENT = CHANGE_EVENT;
