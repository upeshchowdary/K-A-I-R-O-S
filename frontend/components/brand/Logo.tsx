import Link from "next/link";

/** The supplied KAIROS emblem (unaltered artwork, white-backed). Aspect 2.56:1 (trimmed). */
export function Logo({ href, priority }: { href?: string; priority?: boolean }) {
  const img = (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src="/brand/kairos-logo-320.webp"
      srcSet="/brand/kairos-logo-320.webp 320w, /brand/kairos-logo-480.webp 480w, /brand/kairos-logo-720.webp 720w"
      sizes="140px" width={118} height={46} alt="KAIROS"
      fetchPriority={priority ? "high" : undefined} decoding="async"
    />
  );
  return href ? <Link href={href} className="kh-logo" aria-label="KAIROS — home">{img}</Link> : <span className="kh-logo">{img}</span>;
}
