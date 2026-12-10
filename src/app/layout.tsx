import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import Navbar from "@/components/Navbar";
import MoveKeypad from "@/components/MoveKeypad";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "CubeLab — 3D Speedcubing Telemetry & CFOP Coach",
  description:
    "3D virtual cube, deterministic CFOP analysis, smart OLL/PLL trainer and a real-time 1v1 race platform.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${geistMono.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-zinc-950 text-zinc-100">
        <Navbar />
        <div className="flex-1">{children}</div>
        <MoveKeypad />
        <Analytics />
      </body>
    </html>
  );
}