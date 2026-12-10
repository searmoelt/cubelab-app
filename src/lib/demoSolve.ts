import type { SolveRecord } from "@/types/solve";

/**
 * A sample CFOP solve (in share format) so visitors without solves can try Auto F2L.
 * The record is built in memory only; nothing is written to the user's records.
 */
export const DEMO_HASH = "zbVA9jx0hDPwriIZmCsaYry2fIqqtVtrqlC4pc4mU6KS9KP89Mty7e8UJZOxhPB7461_8RvjffvNHcF_cLm64I7g9uJvMxIBdrBridoNOdwvuEOOc4l7dq7uCu9YK971OD__Nb9RcI_wvv_nnn8_fPfyPNe8M7jCxm4kONxZwrO7Dne7OsTDTfUUL13s438nXB9OQK6ww7PbtasxoiTtm8abwIXI-sM-5xoOZET4DzmVmdjz4GOs9d637VA__x29PEZSIohAmUCpShaihCsYKxg6SYEuQmNFrRG2gNGRjJJARWUDmRRRFLxMtJYIVLAqNSD2BLaN1UK1Vrc0oGtErGifWM4QNqSmYCO1oAkpGIpgJpgi1o6AISkYuBUIFqwlkg6gNJYE6n0M2E9emSNN6AXtCKehW0V5P7cgNnHaILmBKqAVMArW_yESyuR0qFdV-pZt6WY2xm3Nz1St6R07TflUbovXrv_8";

export async function loadDemoSolve(): Promise<SolveRecord> {
  const [{ decodeSharedSolve }, { analyzeCfopSolve }] = await Promise.all([import("@/lib/shareSolve"), import("@/lib/cfopAnalyzer")]);
  const solve = await decodeSharedSolve(DEMO_HASH);
  if (!solve) throw new Error("Could not load the sample solve.");
  const cfop = await analyzeCfopSolve(solve.scramble, solve.moves, solve.durationMs);
  if (!cfop) throw new Error("Could not analyze the sample solve.");
  return { ...solve, id: "demo", cfop };
}
