"use client";
/** The pages of one subject, side by side under the top bar. */
import Link from "@/inside/Link";
import { usePathname } from "next/navigation";
import { useI18n } from "@/lib/i18n";
import s from "./trade.module.css";

const PAGES = { money: ["", "/ledger", "/cashflow", "/outcomes"], markets: ["", "/harvest", "/supply"] } as const;
export function Nav({ of }: { of: keyof typeof PAGES }) {
  const { d } = useI18n();
  const path = usePathname();
  // a page further in belongs to the first one: a single mandi to Prices
  const here = PAGES[of].find((p) => p && path === `/app/${of}${p}`) ?? "";
  const names: readonly string[] = d.inside.trade.nav[of];
  return <nav className={s.nav} aria-label={d.inside.trade.nav.label[of]}>{PAGES[of].map((p, i) => <Link key={p} href={`/app/${of}${p}`} aria-current={p !== here ? undefined : path === `/app/${of}${p}` ? "page" : "true"}>{names[i]}</Link>)}</nav>;
}
