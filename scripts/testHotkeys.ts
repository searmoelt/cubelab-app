import assert from "node:assert/strict";
import { DEFAULT_KEY_MAP, KEY_ROWS, MOVE_GROUPS, HOTKEYS_STORAGE_KEY, keyLabel, loadOverrides, mergeKeyMap, sanitizeOverrides } from "@/lib/hotkeys";

// 1. Defaults are intact and only use allowed moves where they are assignable
assert.equal(DEFAULT_KEY_MAP.KeyI, "R");
assert.equal(DEFAULT_KEY_MAP.KeyJ, "U");
assert.equal(DEFAULT_KEY_MAP.KeyF, "U'");
assert.equal(DEFAULT_KEY_MAP.KeyU, "r");
const allowed = new Set(MOVE_GROUPS.flatMap((g) => g.moves));
for (const code of KEY_ROWS.flat()) {
  const m = DEFAULT_KEY_MAP[code];
  if (m) assert(allowed.has(m), `default move ${m} on ${code} must be selectable`);
}
assert.equal(new Set(MOVE_GROUPS.flatMap((g) => g.moves)).size, MOVE_GROUPS.flatMap((g) => g.moves).length, "no duplicate moves in the picker");
console.log("✔ 1. Defaults are selectable and unchanged");

// 2. Merge: override, clear and untouched keys
const merged = mergeKeyMap({ KeyJ: "R2", KeyF: "", Digit1: "x" });
assert.equal(merged.KeyJ, "R2");
assert.equal(merged.KeyF, undefined, "an empty override clears the key");
assert.equal(merged.Digit1, "x", "a new key can be assigned");
assert.equal(merged.KeyK, "R'", "other keys keep their defaults");
assert.equal(DEFAULT_KEY_MAP.KeyJ, "U", "defaults are never mutated");
console.log("✔ 2. Overrides, cleared keys and new keys merge correctly");

// 3. Sanitizing rejects junk
assert.deepEqual(sanitizeOverrides(null), {});
assert.deepEqual(sanitizeOverrides([1, 2]), {});
assert.deepEqual(sanitizeOverrides({ KeyJ: "Q9", Space: "R", KeyK: 5, Escape: "U", KeyL: "F2" }), { KeyL: "F2" });
console.log("✔ 3. Invalid moves, non-assignable keys and bad shapes are dropped");

// 4. Loading from storage tolerates corrupt data
const store = (v: string | null) => ({ getItem: (k: string) => (k === HOTKEYS_STORAGE_KEY ? v : null) });
assert.deepEqual(loadOverrides(store('{"KeyJ":"R2"}')), { KeyJ: "R2" });
assert.deepEqual(loadOverrides(store("{broken")), {});
assert.deepEqual(loadOverrides(store(null)), {});
assert.deepEqual(loadOverrides({ getItem: () => { throw new Error("denied"); } }), {});
console.log("✔ 4. Stored overrides load safely");

// 5. Labels
assert.equal(keyLabel("KeyQ"), "Q");
assert.equal(keyLabel("Digit5"), "5");
assert.equal(keyLabel("Semicolon"), ";");
console.log("✔ 5. Key labels");
console.log("\nAll hotkey tests passed!");
