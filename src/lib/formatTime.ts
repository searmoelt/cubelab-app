/**
 * Formats a duration for display: "12.34s" below one minute, "2:57.66" from one minute on.
 * `decimals` is 0-3. By default the value is rounded; pass `truncate` for a running timer that
 * must never show a time that has not elapsed yet.
 */
export function formatDuration(ms: number, decimals = 2, truncate = false): string {
  const scale = 10 ** decimals;
  const raw = (Math.max(0, ms) / 1000) * scale;
  // Tiny epsilon so values like 1.005 s (stored as 1004.9999…) do not round down by accident.
  const units = truncate ? Math.floor(raw + 1e-9) : Math.round(raw + 1e-9);
  const totalSeconds = Math.floor(units / scale);
  const fraction = decimals > 0 ? `.${String(units % scale).padStart(decimals, "0")}` : "";
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  if (minutes === 0) return `${seconds}${fraction}s`;
  return `${minutes}:${String(seconds).padStart(2, "0")}${fraction}`;
}
