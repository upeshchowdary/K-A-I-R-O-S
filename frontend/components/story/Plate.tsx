/* eslint-disable @next/next/no-img-element */
import { STORY_ASSETS, type PlateKey } from "./assets.generated";

const srcset = (key: PlateKey, fmt: "avif" | "webp") =>
  STORY_ASSETS[key].widths.map((w) => `/story/${key}-${w}.${fmt} ${w}w`).join(", ");

/**
 * Art-directed, responsive plate (native Blender render, never upscaled). Portrait crop on phones.
 * LQIP blur sits behind; explicit dimensions prevent layout shift. Decorative unless `alt` given.
 */
export function Plate({ plate, portrait, alt = "", sizes = "100vw", priority, className, objectPosition }: {
  plate: PlateKey; portrait?: PlateKey; alt?: string; sizes?: string; priority?: boolean; className?: string; objectPosition?: string;
}) {
  const a = STORY_ASSETS[plate];
  const fallback = a.widths.includes(1920 as never) ? 1920 : a.widths[a.widths.length - 1];
  return (
    <picture className={`plate ${className ?? ""}`} style={{ backgroundImage: `url(${a.lqip})` }}>
      {portrait && <source media="(max-width: 767px) and (orientation: portrait)" type="image/avif" srcSet={srcset(portrait, "avif")} sizes="100vw" />}
      {portrait && <source media="(max-width: 767px) and (orientation: portrait)" type="image/webp" srcSet={srcset(portrait, "webp")} sizes="100vw" />}
      <source type="image/avif" srcSet={srcset(plate, "avif")} sizes={sizes} />
      <source type="image/webp" srcSet={srcset(plate, "webp")} sizes={sizes} />
      <img src={`/story/${plate}-${fallback}.webp`} width={a.w} height={a.h} alt={alt} aria-hidden={alt ? undefined : true}
        loading={priority ? "eager" : "lazy"} fetchPriority={priority ? "high" : "auto"} decoding="async" style={objectPosition ? { objectPosition } : undefined} />
    </picture>
  );
}
