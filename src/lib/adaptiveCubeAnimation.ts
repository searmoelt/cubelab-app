/** Visual queue pacing only. No solve timestamps or puzzle state are changed. */
export function adaptiveAnimation(baseTempo: number, baseSpacingMs: number, pendingMoves: number) {
  // csTimer-inspired catch-up: gain 50% per waiting move, capped to keep
  // the cube readable. Keep the existing preset unchanged with no backlog.
  const pending = Math.max(0, Math.floor(pendingMoves));
  const multiplier = Math.min(2.5, 1 + pending * 0.5);
  return {
    tempo: baseTempo * multiplier,
    spacingMs: Math.max(12, Math.round(baseSpacingMs / multiplier)),
  };
}
