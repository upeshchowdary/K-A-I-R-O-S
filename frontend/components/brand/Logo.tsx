import Link from "next/link";

/** The supplied KAIROS emblem: artwork unchanged, white backing removed (scripts/build-redesign-assets.mjs). Aspect 2.56:1. */
export function Logo({ href, priority }: { href?: string; priority?: boolean }) {
  const img = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/story/v2/logo-240.webp"
      srcSet="/story/v2/logo-240.webp 240w, /story/v2/logo-480.webp 480w, /story/v2/logo-720.webp 720w"
      sizes="104px" width={97} height={38} alt="KAIROS"
      fetchPriority={priority ? "high" : undefined} decoding="async"
    />
  );
  return href ? <Link href={href} className="kh-logo" aria-label="KAIROS — home">{img}</Link> : <span className="kh-logo">{img}</span>;
}
