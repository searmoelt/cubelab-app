import assert from "node:assert/strict";
import { formatDuration } from "@/lib/formatTime";

// 1. Below one minute keeps the familiar seconds format
assert.equal(formatDuration(0), "0.00s");
assert.equal(formatDuration(12340), "12.34s");
assert.equal(formatDuration(59990), "59.99s");
console.log("✔ 1. Under a minute");

// 2. From one minute on it switches to m:ss.cc (the user's 177.66 s example)
assert.equal(formatDuration(60000), "1:00.00");
assert.equal(formatDuration(177660), "2:57.66");
assert.equal(formatDuration(65050), "1:05.05");
assert.equal(formatDuration(3_725_000), "62:05.00");
console.log("✔ 2. One minute and more");

// 3. Rounding never produces "60.00s" and never goes backwards across the boundary
assert.equal(formatDuration(59996), "1:00.00");
assert.equal(formatDuration(59994), "59.99s");
console.log("✔ 3. Rounding at the minute boundary");

// 4. Decimals and truncation
assert.equal(formatDuration(12345, 1), "12.3s");
assert.equal(formatDuration(65432, 1), "1:05.4");
assert.equal(formatDuration(12349, 2, true), "12.34s");
assert.equal(formatDuration(59999, 2, true), "59.99s");
assert.equal(formatDuration(12345, 0), "12s");
console.log("✔ 4. Decimals and truncation");

// 5. Negative values clamp to zero
assert.equal(formatDuration(-500), "0.00s");
console.log("✔ 5. Negative values");

console.log("\nAll time format tests passed!");
