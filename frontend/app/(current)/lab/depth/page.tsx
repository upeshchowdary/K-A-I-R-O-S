import fs from "node:fs";
import path from "node:path";
import { notFound } from "next/navigation";
import DepthLab from "@/components/depth-engine/DepthLab";
import { parseScene, SCENE_ID_RE, sceneBaseUrl } from "@/components/depth-engine/contract";
import overview from "@/lib/i18n/overview.en.json";

const SCENES_DIR = path.join(process.cwd(), "public", "overview", "scenes");
const PREFERRED = ["ch01-sky", "test-lab"];

/** ch01's copy key comes from the shot manifest (single source of truth); defaults to "ch01". */
function ch01CopyKey(): string {
  try {
    const m = JSON.parse(fs.readFileSync(path.join(process.cwd(), "..", "docs", "frontend", "overview", "SHOT_MANIFEST.json"), "utf8")) as { chapters?: Array<{ id: string; copyKey?: string }> };
    return m.chapters?.find((c) => c.id === "ch01")?.copyKey ?? "ch01";
  } catch { return "ch01"; }
}

function credits(scene: ReturnType<typeof parseScene>): string {
  const out = [scene.source.attribution ?? `${scene.source.author} (${scene.source.licence})`];
  const storm = scene.skyPlates?.storm?.source;
  if (storm && storm !== "self") out.push(storm.attribution ?? `${storm.author} (${storm.licence})`);
  return out.join(" · ");
}

export default async function DepthLabPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const q = await searchParams;
  const asked = typeof q.scene === "string" ? q.scene : null;
  if (asked !== null && !SCENE_ID_RE.test(asked)) notFound();
  const sceneId = asked ?? PREFERRED.find((id) => fs.existsSync(path.join(SCENES_DIR, id, "scene.json"))) ?? "test-lab";
  let scene;
  try { scene = parseScene(JSON.parse(fs.readFileSync(path.join(SCENES_DIR, sceneId, "scene.json"), "utf8"))); }
  catch { notFound(); }
  const chapters = overview.chapters as Record<string, { kicker: string; headline: string }>;
  const copy = chapters[ch01CopyKey()] ?? chapters.ch01!;
  const cropX = typeof q.cx === "string" && Number.isFinite(Number(q.cx)) ? Math.min(1, Math.max(0, Number(q.cx))) : scene.focusHints.find((h) => h.id === "crop")?.u ?? 0.5;
  return (
    <DepthLab
      sceneId={sceneId}
      posterUrl={sceneBaseUrl(sceneId) + scene.poster}
      credit={credits(scene)}
      copy={{ kicker: copy.kicker, headline: copy.headline }}
      cropX={cropX}
    />
  );
}
