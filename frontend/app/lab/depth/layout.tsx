import "@fontsource-variable/fraunces/full.css";
import type { Metadata } from "next";

// Engine test route: not linked from any navigation and never indexed.
export const metadata: Metadata = {
  title: "Depth engine lab",
  robots: { index: false, follow: false, nocache: true },
};

export default function DepthLabLayout({ children }: { children: React.ReactNode }) {
  return children;
}
