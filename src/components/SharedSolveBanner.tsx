"use client";

import { Link2 } from "lucide-react";

/** Info strip shown on the coach pages while a shared solve is displayed. */
export function SharedSolveBanner({ shared }: { shared: boolean }) {
  if (!shared) return null;
  const hash = window.location.hash;
  return (
    <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-emerald-800/60 bg-emerald-950/20 p-3 text-sm">
      <p className="flex items-center gap-2 text-emerald-200">
        <Link2 className="h-4 w-4 shrink-0" />
        You are viewing a single shared solve. Your own records are not used or changed in this view.
      </p>
      <div className="flex gap-2">
        <a href={`/share${hash}`} className="rounded-lg border border-emerald-700 px-3 py-1.5 text-xs text-emerald-200 hover:bg-emerald-950/60">Back to the solve page</a>
        <a href={window.location.pathname} className="rounded-lg border border-zinc-700 px-3 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800">Show my own data</a>
      </div>
    </div>
  );
}
