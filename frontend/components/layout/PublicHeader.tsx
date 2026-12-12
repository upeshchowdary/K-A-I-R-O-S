"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Menu, SlidersHorizontal, X } from "lucide-react";
import { Logo } from "@/components/brand/Logo";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { useI18n } from "@/lib/i18n";
import { useDemo, type MotionPref, type QualityPref } from "@/lib/store";
import { useMotion } from "./Prefs";

/**
 * Public header: a floating cream "island" (logo, Overview / Features / About, display settings, Open demo).
 * It hides while reading downwards and returns on any upward scroll (NN/g: sticky nav as an escape hatch).
 * `overlay` floats it over a full-bleed hero; `onDark` gives the in-flow band a dark ground (overview film).
 */
export function PublicHeader({ onDark = false, overlay = false }: { onDark?: boolean; overlay?: boolean }) {
  const { d } = useI18n();
  const path = usePathname();
  const [menu, setMenu] = useState(false);
  const [prefs, setPrefs] = useState(false);
  const ref = useRef<HTMLElement>(null);
  const motion = useMotion();
  const quality = useDemo((s) => s.quality);
  const set = useDemo((s) => s.set);

  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = () => document.documentElement.style.setProperty("--header-total", `${Math.round(el.getBoundingClientRect().height)}px`);
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const [hidden, setHidden] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    let last = window.scrollY;
    const on = () => {
      const y = window.scrollY;
      setScrolled(y > 24);
      if (Math.abs(y - last) > 6) { setHidden(y > last && y > 240); last = y; }
    };
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  const [lastPath, setLastPath] = useState(path);
  if (lastPath !== path) { setLastPath(path); setMenu(false); setPrefs(false); }

  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") { setMenu(false); setPrefs(false); } };
    document.addEventListener("keydown", k);
    return () => document.removeEventListener("keydown", k);
  }, []);

  const links = [
    ["/", d.nav.overview],
    ["/features", d.nav.features],
    ["/about", d.nav.about],
  ] as const;
  const cur = (h: string) => (h === "/" ? path === "/" : path?.startsWith(h));

  return (
    <>
      <a href="#main" className="skip-link">{d.common.skipToContent}</a>
      <header ref={ref} className="ph-head" data-dark={onDark || undefined} data-overlay={overlay || undefined} data-hidden={(hidden && !menu && !prefs) || undefined} data-scrolled={scrolled || undefined}>
        <div className="ph-head-row">
          <Logo href="/" priority />
          <nav aria-label={d.common.mainNavigation} className="ph-nav">
            <ul>
              {links.map(([h, l]) => (
                <li key={h}>
                  <Link href={h} aria-current={cur(h) ? "page" : undefined}>
                    {l}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>
          <div className="ph-utils">
            <button
              type="button"
              className="icon-btn ph-prefs-btn"
              aria-expanded={prefs}
              aria-controls="pub-prefs"
              onClick={() => { setPrefs((p) => !p); setMenu(false); }}
              aria-label={d.public.settings}
              title={d.public.settings}
            >
              <SlidersHorizontal aria-hidden />
            </button>
            <TactileButton href="/demo/start" variant="primary" size="sm" className="ph-cta">
              {d.nav.openDemo}
            </TactileButton>
            <button
              type="button"
              className="icon-btn ph-menu-btn"
              aria-expanded={menu}
              aria-controls="pub-menu"
              onClick={() => setMenu((m) => !m)}
            >
              {menu ? <X aria-hidden /> : <Menu aria-hidden />}
              <span className="sr-only">{menu ? d.public.closeMenu : d.public.menu}</span>
            </button>
          </div>
        </div>
        {menu && (
          <nav id="pub-menu" aria-label={d.public.menu} className="ph-menu">
            <ul>
              {links.map(([h, l]) => (
                <li key={h}><Link href={h} aria-current={cur(h) ? "page" : undefined}>{l}</Link></li>
              ))}
              <li><Link href="/app/today">{d.nav.today} — Workspace</Link></li>
            </ul>
            <button
              type="button"
              className="btn btn-secondary btn-sm ph-menu-prefs"
              aria-expanded={prefs}
              aria-controls="pub-prefs"
              onClick={() => setPrefs((p) => !p)}
            >
              {d.public.settings}
            </button>
          </nav>
        )}
        {prefs && (
          <div id="pub-prefs" className="ph-prefs" role="region" aria-label={d.public.settings}>
            <fieldset>
              <legend className="label">{d.prefs.motion}</legend>
              {(["full", "reduced", "off"] as MotionPref[]).map((m) => (
                <label key={m} className="chip" aria-checked={motion === m}>
                  <input className="sr-only" type="radio" name="pm" checked={motion === m} onChange={() => set("motion", m)} />
                  {d.prefs[`motion${m[0]!.toUpperCase()}${m.slice(1)}` as "motionFull"]}
                </label>
              ))}
            </fieldset>
            <fieldset>
              <legend className="label">{d.prefs.quality}</legend>
              {(["auto", "light", "high"] as QualityPref[]).map((q) => (
                <label key={q} className="chip" aria-checked={quality === q}>
                  <input className="sr-only" type="radio" name="pq" checked={quality === q} onChange={() => set("quality", q)} />
                  {d.prefs[q === "auto" ? "qualityAuto" : q === "light" ? "qualityLight" : "qualityHigh"]}
                </label>
              ))}
            </fieldset>
          </div>
        )}
      </header>
    </>
  );
}
