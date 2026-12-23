import fs from "node:fs";
import path from "node:path";
import type { Metadata } from "next";
import StoryPreview, { type ChapterCopy } from "@/components/depth-engine/StoryPreview";
import { STORY_CHAPTERS } from "@/components/depth-engine/story";
import { parseScene, sceneBaseUrl } from "@/components/depth-engine/contract";
import overview from "@/lib/i18n/overview.en.json";
import { OverviewAfter } from "@/components/story/OverviewAfter";
import { SiteFooter } from "@/components/story/v2/SiteFooter";
import { LiveReading } from "@/components/story/v2/LiveReading";
import { HomeIntro } from "@/components/story/HomeIntro";

export const metadata: Metadata = {
  title: "KAIROS — Every season. Every decision. A better-informed harvest.",
  description: "From monsoon clouds and wind-swept paddy terraces to verified farm margins — experience KAIROS.",
};

const SCENES_DIR = path.join(process.cwd(), "public", "overview", "scenes");

interface ManifestChapter { id: string; copyKey?: string; mobileCrop?: { centerX?: number }; segments?: Array<{ fStop?: number[] }> }

function manifest(): ManifestChapter[] {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(process.cwd(), "..", "docs", "frontend", "overview", "SHOT_MANIFEST.json"), "utf8")) as { chapters?: ManifestChapter[] };
    return m.chapters ?? [];
  } catch { return []; }
}

function poster(sceneId: string): string | null {
  try {
    const s = parseScene(JSON.parse(fs.readFileSync(path.join(SCENES_DIR, sceneId, "scene.json"), "utf8")));
    return sceneBaseUrl(sceneId) + s.poster;
  } catch { return null; }
}

export default function Home() {
  const man = manifest();
  type Beat = { kicker: string; headline: string; support?: string; proof?: string };
  const chapters = overview.chapters as Record<string, Beat & { a11y?: string; more?: Beat }>;
  const copy: ChapterCopy[] = STORY_CHAPTERS.map((c) => {
    const m = man.find((x) => x.id === c.id);
    const k = chapters[m?.copyKey ?? c.id] ?? chapters[c.id]!;
    return {
      id: c.id,
      kicker: k.kicker,
      headline: k.headline,
      support: k.support,
      proof: k.proof,
      a11y: k.a11y,
      more: k.more,
      fNumber: m?.segments?.[0]?.fStop?.[0],
      cropX: m?.mobileCrop?.centerX,
      poster: poster(c.sceneId),
    };
  });
  return <StoryPreview copy={copy} intro={<HomeIntro filmId="film" />} after={<OverviewAfter />} footer={<SiteFooter />} extras={{ ch01b: <LiveReading /> }} skipTo="ov-season" />;
}
