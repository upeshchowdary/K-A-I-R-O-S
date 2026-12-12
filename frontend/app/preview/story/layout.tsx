import "@fontsource-variable/fraunces/full.css";
import type { Metadata } from "next";

// Story preview (ch01–ch03 assembled for scroll testing): not linked from any navigation, never indexed.
export const metadata: Metadata = {
  title: "Story preview",
  robots: { index: false, follow: false, nocache: true },
};

export default function StoryPreviewLayout({ children }: { children: React.ReactNode }) {
  return children;
}
