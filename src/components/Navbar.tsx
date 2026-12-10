"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, useSyncExternalStore } from "react";
import { SHARE_HASH_RE } from "@/lib/solveSource";
import { Box, Swords, GraduationCap, BarChart3, Timer, Keyboard } from "lucide-react";
import HotkeysDialog from "@/components/HotkeysDialog";

const NAV_ITEMS = [
  { href: "/", label: "Timer", icon: Timer, match: (p: string) => p === "/" },
  { href: "/battle", label: "1v1 Battle", icon: Swords, match: (p: string) => p.startsWith("/battle") },
  { href: "/trainer", label: "Trainer", icon: GraduationCap, match: (p: string) => p.startsWith("/trainer") },
  { href: "/coach", label: "Coach", icon: BarChart3, match: (p: string) => p.startsWith("/coach") },
];

const COACH_TABS = [
  { href: "/coach", label: "General Analysis" },
  { href: "/coach/personal", label: "Personal OLL/PLL" },
  { href: "/coach/auto-f2l", label: "Auto F2L" },
  { href: "/coach/f2l", label: "F2L Lab" },
];

function subscribeHash(cb: () => void) {
  window.addEventListener("hashchange", cb);
  return () => window.removeEventListener("hashchange", cb);
}

export default function Navbar() {
  const rawHash = useSyncExternalStore(subscribeHash, () => window.location.hash, () => "");
  // So the solve is not lost when moving between coach tabs while a shared solve is displayed.
  const shareHash = SHARE_HASH_RE.test(rawHash) ? rawHash : "";
  const pathname = usePathname() || "/";
  const inCoach = pathname.startsWith("/coach");
  const [hotkeysOpen, setHotkeysOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 border-b border-zinc-800/90 bg-zinc-950/90 backdrop-blur-md">
      {/* Same width as the dashboard (1560px) so the logo and the menu line up with the page content on both ends. */}
      {/* From xl up the header uses the dashboard's column grid: the menu ends at the right edge of the middle column (the PB / solves bar) and Hotkeys sits in the right column, sized like the Focus Mode button. */}
      <div className="mx-auto flex max-w-[calc(1560px+3rem)] flex-wrap items-center justify-between gap-x-4 gap-y-1 px-4 py-1.5 sm:h-14 sm:flex-nowrap sm:py-0 md:px-6 xl:grid xl:grid-cols-[290px_minmax(0,1fr)_340px]">
        <Link href="/" className="flex items-center gap-2 text-white hover:opacity-90">
          <span className="flex h-7 w-7 items-center justify-center rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-emerald-400">
            <Box className="h-4 w-4" />
          </span>
          <span className="text-base font-bold tracking-tight">
            Cube<span className="text-emerald-400">Lab</span>
          </span>
        </Link>

        <div className="flex w-full items-center gap-1 sm:w-auto xl:contents">
          <nav aria-label="Main menu" className="flex w-full items-center gap-1 sm:w-auto xl:col-start-2 xl:min-w-0 xl:justify-self-end">
            {NAV_ITEMS.map(({ href, label, icon: Icon, match }) => {
              const active = match(pathname);
              return (
                <Link
                  key={href}
                  href={href}
                  className={`flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-lg px-2 py-1.5 text-xs font-medium transition-colors sm:flex-none sm:px-3 sm:text-sm ${
                    active
                      ? "border border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                      : "border border-transparent text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
                  }`}
                >
                  <Icon className="hidden h-3.5 w-3.5 shrink-0 min-[360px]:block" />
                  <span>{label}</span>
                </Link>
              );
            })}
          </nav>
          <span aria-hidden="true" className="mx-1 hidden h-5 w-px bg-zinc-800 sm:block xl:hidden" />
            <button
              type="button"
              onClick={() => setHotkeysOpen(true)}
              aria-haspopup="dialog"
              aria-expanded={hotkeysOpen}
              title="Keyboard shortcuts"
              className={`hidden cursor-pointer items-center gap-1.5 rounded-lg border px-2.5 py-1.5 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-emerald-400 sm:flex sm:px-3 sm:text-sm xl:col-start-3 xl:w-28 xl:justify-center xl:justify-self-start xl:px-3 xl:text-xs ${
                hotkeysOpen
                  ? "border-emerald-500/30 bg-emerald-500/15 text-emerald-300"
                  : "border-zinc-800 text-zinc-300 hover:border-zinc-700 hover:bg-zinc-900 hover:text-zinc-100 xl:bg-zinc-900 xl:text-zinc-400"
              }`}
            >
              <Keyboard className="h-3.5 w-3.5 shrink-0" />
              <span>Hotkeys</span>
            </button>
        </div>
      </div>
      {hotkeysOpen && <HotkeysDialog onClose={() => setHotkeysOpen(false)} />}

      {inCoach && (
        <div className="border-t border-zinc-800/70 bg-zinc-950/95">
          <nav
            aria-label="Coach submenu"
            className="mx-auto flex max-w-[calc(1560px+3rem)] items-center gap-1 overflow-x-auto px-4 py-1.5 md:px-6"
          >
            {COACH_TABS.map((tab) => {
              const active = pathname === tab.href;
              return (
                <Link
                  key={tab.href}
                  href={`${tab.href}${shareHash}`}
                  className={`whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? "bg-zinc-800 text-emerald-300"
                      : "text-zinc-400 hover:bg-zinc-900 hover:text-zinc-200"
                  }`}
                >
                  {tab.label}
                </Link>
              );
            })}
          </nav>
        </div>
      )}
    </header>
  );
}
