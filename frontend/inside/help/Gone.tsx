"use client";
/** An address inside the farm pages that nothing answers. The menu stays, so nobody is thrown out of their farm by a mistyped link. */
import { ButtonLink, PageHead } from "@/inside/kit";
import { useI18n } from "@/lib/i18n";

export function Gone() {
  const t = useI18n().d.inside.help.gone;
  return <PageHead title={t.title} note={t.note}><ButtonLink href="/app/more/home">{t.all}</ButtonLink><ButtonLink look="main" href="/app/today">{t.today}</ButtonLink></PageHead>;
}
