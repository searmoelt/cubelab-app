"use client";

import { useEffect, useRef, useState } from "react";
import { buildShareUrl, isShareSupported } from "@/lib/shareSolve";
import type { SolveRecord } from "@/types/solve";

/** Copies to the clipboard; the result is shown on the button for a short time. */
export function CopyButton({ label, getText, title, disabled }: { label: string; getText: () => string; title?: string; disabled?: boolean }) {
  const [state, setState] = useState<"idle" | "done" | "error">("idle");
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timerRef.current) clearTimeout(timerRef.current); }, []);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(getText());
      setState("done");
    } catch {
      setState("error");
    }
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = setTimeout(() => setState("idle"), 1600);
  };
  return (
    <button
      type="button"
      onClick={() => void copy()}
      title={title}
      disabled={disabled}
      className="rounded-md border border-zinc-700 bg-zinc-900 px-2 py-1 text-[11px] font-mono text-zinc-300 hover:bg-zinc-800 cursor-pointer disabled:cursor-wait disabled:opacity-50"
    >
      {state === "done" ? "Copied ✓" : state === "error" ? "Copy failed" : label}
    </button>
  );
}

/** Turns the solve into a serverless share link and copies it (the button is disabled until the link is ready). */
export function ShareLinkButton({ solve }: { solve: SolveRecord }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    if (!isShareSupported()) return;
    buildShareUrl(solve, window.location.origin)
      .then((u) => { if (!cancelled) setUrl(u); })
      .catch(() => { if (!cancelled) setUrl(null); });
    return () => { cancelled = true; };
  }, [solve]);
  if (!isShareSupported()) return null;
  return (
    <CopyButton
      label="Copy share link"
      title="The whole solve is carried inside the link and is not saved on a server. Whoever opens the link sees the analysis and the 3D replay."
      disabled={url === null}
      getText={() => url ?? ""}
    />
  );
}
