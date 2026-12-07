"use client";
import Link from "next/link";
import { useI18n } from "@/lib/i18n";
import { useStoryText } from "@/lib/i18n/story";
import { Logo } from "@/components/brand/Logo";

export function StoryFooter() {
  const { d } = useI18n();
  const t = useStoryText();
  return (
    <footer className="story-foot">
      <div className="ch-in foot-grid">
        <div><Logo href="/" /><p className="meta" style={{ maxWidth: "46ch", marginTop: 12 }}>{d.public.footerScope}</p></div>
        <nav aria-label={t.footer.story}><p className="foot-h">{t.footer.story}</p><ul><li><Link href="/">{d.nav.overview}</Link></li><li><Link href="/features">{d.nav.features}</Link></li><li><Link href="/about">{d.nav.about}</Link></li></ul></nav>
        <nav aria-label={t.footer.demo}><p className="foot-h">{t.footer.demo}</p><ul><li><Link href="/demo/start">{d.nav.openDemo}</Link></li><li><Link href="/app/today">{d.nav.today}</Link></li><li><Link href="/app/maps">{d.nav.maps}</Link></li><li><Link href="/app/more/help">{d.more.help.title}</Link></li></ul></nav>
      </div>
      <div className="ch-in foot-bar"><span>{t.footer.rights}</span><span>{d.public.privacyNote}</span></div>
    </footer>
  );
}
