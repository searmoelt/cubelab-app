import type { Metadata } from "next";
import ShareView from "@/components/ShareView";

export const metadata: Metadata = {
  title: "Shared solve — CubeLab",
  description: "CFOP analysis and 3D replay of a cube solve shared with CubeLab.",
  robots: { index: false, follow: false },
};

export default function SharePage() {
  return <ShareView />;
}
