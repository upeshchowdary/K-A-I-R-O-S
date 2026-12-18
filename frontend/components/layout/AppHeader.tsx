"use client";
import Link from "next/link";
import { useCatalog } from "@/lib/data";
import { usePathname } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  Activity, Bell, BookOpen, ChevronDown, ClipboardCheck, GitCompareArrows, Landmark, Layers, LifeBuoy, LineChart, Map as MapIcon,
  MessageCircle, Search, Settings, ShieldCheck, ShoppingBasket, Sprout, Sun, Undo2, Users, Wallet, LayoutGrid, type LucideIcon,
} from "lucide-react";
import { motion } from "motion/react";
import { useI18n } from "@/lib/i18n";
import { matchRoute, PRIMARY_NAV, COMPACT_NAV_GROUPS, MORE_MENU, hrefFor, type NavGroup } from "@/lib/route-map";
import { Logo } from "@/components/brand/Logo";
import { SearchDialog } from "./SearchDialog";
import { useMotion } from "./Prefs";
import { useDemo } from "@/lib/store";
import { farmApi } from "@/lib/api/client";
import { useAssistant } from "@/lib/assistant/store";
import { FarmSwitcher } from "./FarmSwitcher";

const ICONS: Record<string, LucideIcon> = {
  Sun, Sprout, Map: MapIcon, LineChart, Wallet, ShoppingBasket, MessageCircle, GitCompareArrows, ShieldCheck, Users, Layers,
  BookOpen, Landmark, ClipboardCheck, Bell, Settings, LifeBuoy, Undo2, Activity,
};

/** Keeps --header-total in sync with real rendered header height. */
function useHeaderHeight(ref: React.RefObject<HTMLElement | null>) {
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = () => document.documentElement.style.setProperty("--header-total", `${Math.round(el.getBoundingClientRect().height)}px`);
    apply();
    const ro = new ResizeObserver(apply);
    ro.observe(el);
    return () => ro.disconnect();
  }, [ref]);
}

type NavMode = "inline" | "tworow" | "compact";
function useNavFits(probe: React.RefObject<HTMLElement | null>, deps: unknown[]): NavMode {
  const [mode, setMode] = useState<NavMode>("inline");
  useLayoutEffect(() => {
    const el = probe.current;
    if (!el) return;
    const nav = el.querySelector<HTMLElement>(".kn-inline");
    const ul = nav?.querySelector("ul");
    const check = () => {
      if (!nav || !ul) return;
      const need = ul.scrollWidth;
      if (window.innerWidth >= 768 && need <= nav.clientWidth - 8) setMode("inline");
      else if (window.innerWidth >= 768 && need <= window.innerWidth - 32) setMode("tworow");
      else setMode("compact");
    };
    check();
    const ro = new ResizeObserver(check);
    ro.observe(el);
    if (nav) ro.observe(nav);
    document.fonts?.ready.then(check);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return mode;
}

export function AppHeader() {
  const { NOTIFICATIONS } = useCatalog();
  const { d } = useI18n();
  const pathname = usePathname() ?? "/app/today";
  const match = matchRoute(pathname);
  const group: NavGroup = match?.def.group ?? "today";
  const headerRef = useRef<HTMLElement>(null);
  const probeRef = useRef<HTMLDivElement>(null);
  const mode = useNavFits(probeRef, []);
  const fits = mode === "inline";
  const pref = useMotion();
  const [moreOpen, setMoreOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [apiLive, setApiLive] = useState<boolean | null>(null);
  const moreBtn = useRef<HTMLButtonElement>(null);
  const openAsk = useAssistant((s) => s.setDrawerOpen);
  const onAsk = pathname === "/app/ask";
  const read = useDemo((s) => s.readNotifications);
  const unread = NOTIFICATIONS.filter((n) => !read.includes(n.id)).length;
  useHeaderHeight(headerRef);
  const [scrolled, setScrolled] = useState(false);
  useEffect(() => {
    const on = () => setScrolled(window.scrollY > 8);
    on();
    window.addEventListener("scroll", on, { passive: true });
    return () => window.removeEventListener("scroll", on);
  }, []);

  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) { setLastPath(pathname); setMoreOpen(false); }

  useEffect(() => {
    let alive = true;
    farmApi.healthLive().then((r) => { if (alive) setApiLive(r.connected && r.ok); });
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setSearchOpen(true); }
    };
    window.addEventListener("keydown", onKey);
    return () => { alive = false; window.removeEventListener("keydown", onKey); };
  }, []);

  const label = (g: NavGroup, compact = false) => (g === "farm" && compact ? d.nav.farmShort : d.nav[g as keyof typeof d.nav] as string);
  const visibleCompact = COMPACT_NAV_GROUPS;
  const moreCurrent = mode !== "compact" ? group === "more" : !visibleCompact.includes(group);

  const navLink = (item: (typeof PRIMARY_NAV)[number], compact: boolean) => {
    const Icon = ICONS[item.icon]!;
    const active = group === item.group;
    return (
      <li key={item.group} data-g={item.group}>
        <Link href={item.href} aria-current={active ? "page" : undefined} className="kn-link" data-active={active || undefined}>
          {compact && <Icon aria-hidden className="kn-ico" />}
          <span>{label(item.group, compact)}</span>
          {active && !compact && pref === "full" && (
            <motion.span
              layoutId="kn-active-pill"
              className="kn-pill-bar"
              transition={{ type: "spring", stiffness: 420, damping: 34 }}
              aria-hidden
            />
          )}
        </Link>
      </li>
    );
  };

  const moreButton = (
    <li data-g="more">
      <button
        ref={moreBtn}
        type="button"
        className="kn-link"
        aria-expanded={moreOpen}
        aria-controls="more-panel"
        data-active={moreCurrent || undefined}
        aria-current={moreCurrent ? "page" : undefined}
        onClick={() => setMoreOpen((o) => !o)}
      >
        {mode === "compact" && <LayoutGrid aria-hidden className="kn-ico" />}
        <span>{d.nav.more}</span>
        <ChevronDown aria-hidden className="kn-chev" data-open={moreOpen || undefined} />
      </button>
    </li>
  );

  return (
    <>
      <a href="#main" className="skip-link">{d.common.skipToContent}</a>
      <header ref={headerRef} className="kh" data-compact={!fits || undefined} data-mode={mode} data-scrolled={scrolled || undefined}>
        <div className="kh-row1">
          <div className="kh-id"><Logo href="/app/today" /><span className="kh-slash" aria-hidden /><FarmSwitcher apiLive={apiLive} /></div>
          {fits && (
            <nav aria-label={d.common.mainNavigation} className="kn kn-inline">
              <ul>{PRIMARY_NAV.map((n) => navLink(n, false))}{moreButton}</ul>
            </nav>
          )}
          <div className="kh-utils">
            <button type="button" className="kh-search" onClick={() => setSearchOpen(true)} aria-haspopup="dialog" aria-label={d.nav.search}>
              <Search aria-hidden />
              <span className="kh-search-label">{d.nav.search}</span>
              <kbd className="kh-kbd" aria-hidden>⌘K</kbd>
            </button>
            {onAsk
              ? <span className="kh-ask" data-active aria-current="page"><MessageCircle aria-hidden /><span>{d.nav.ask}</span></span>
              : <button type="button" className="kh-ask" title={d.nav.ask} onClick={() => openAsk(true)}><MessageCircle aria-hidden /><span>{d.nav.ask}</span></button>}
            <Link href="/app/more/notifications" className="icon-btn kh-bell" aria-label={`${d.nav.notifications}${unread ? ` (${unread})` : ""}`}>
              <Bell aria-hidden />{unread > 0 && <span className="kh-badge" aria-hidden>{unread}</span>}
            </Link>
            <Link href="/app/more/settings" className="kh-profile" aria-label={`${d.nav.profile}: ${d.nav.profileName}`}>
              <span aria-hidden>UC</span>
            </Link>
          </div>
        </div>
        {mode === "tworow" && (
          <nav aria-label={d.common.mainNavigation} className="kn kn-tworow">
            <ul>{PRIMARY_NAV.map((n) => navLink(n, false))}{moreButton}</ul>
          </nav>
        )}
        {mode === "compact" && (
          <nav aria-label={d.common.mainNavigation} className="kn kn-compact">
            <ul>{PRIMARY_NAV.filter((n) => visibleCompact.includes(n.group)).map((n) => navLink(n, true))}{moreButton}</ul>
          </nav>
        )}
        {moreOpen && <MorePanel compact={mode === "compact"} onClose={(focusBack) => { setMoreOpen(false); if (focusBack) moreBtn.current?.focus(); }} />}
      </header>
      <div ref={probeRef} className="kn-probe" aria-hidden inert>
        <div className="kh-row1"><div className="kh-id"><Logo /><span className="kh-slash" /><span className="fs-trigger fs-probe" /></div><nav className="kn kn-inline"><ul>{PRIMARY_NAV.map((n) => <li key={n.group}><span className="kn-link"><span>{label(n.group)}</span></span></li>)}<li><span className="kn-link"><span>{d.nav.more}</span><ChevronDown className="kn-chev" /></span></li></ul></nav><div className="kh-utils"><span className="kh-search"><Search /><span className="kh-search-label">{d.nav.search}</span></span><span className="kh-ask"><MessageCircle /><span>{d.nav.ask}</span></span><span className="icon-btn" /><span className="kh-profile" /></div></div>
      </div>
      <SearchDialog open={searchOpen} onOpenChange={setSearchOpen} />
    </>
  );
}

function MorePanel({ compact, onClose }: { compact: boolean; onClose: (focusBack: boolean) => void }) {
  const { d } = useI18n();
  const ref = useRef<HTMLDivElement>(null);
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });

  useEffect(() => {
    const close = (f: boolean) => closeRef.current(f);
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") close(true); };
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node;
      if (ref.current && !ref.current.contains(t) && !(t as HTMLElement).closest?.("[aria-controls='more-panel']")) close(false);
    };
    document.addEventListener("keydown", onKey);
    document.addEventListener("pointerdown", onDown);
    ref.current?.querySelector<HTMLAnchorElement>("a")?.focus();
    return () => { document.removeEventListener("keydown", onKey); document.removeEventListener("pointerdown", onDown); };
  }, []);

  const item = (id: string, icon: string, title: string, desc?: string) => {
    const Icon = ICONS[icon] ?? LayoutGrid;
    return (
      <li key={id}>
        <Link href={hrefFor(id)} className="mp-item">
          <span className="mp-ico"><Icon aria-hidden /></span>
          <span><span className="mp-title">{title}</span>{desc && <span className="mp-desc">{desc}</span>}</span>
        </Link>
      </li>
    );
  };
  const featureFor = (route: string) => {
    const map: Record<string, keyof typeof d.features> = { scenarios: "F02", check: "F03", groups: "F05", supply: "F08", knowledge: "F06", schemes: "F11", actions: "F10", markets: "F04", money: "F07", inputs: "F03", ask: "F09" };
    const f = map[route];
    return f ? (d.features[f] as { name: string; desc: string }) : undefined;
  };

  return (
    <div id="more-panel" ref={ref} className="mp" role="region" aria-label={d.nav.more}>
      <div className="mp-inner wrap">
        {compact && (
          <section>
            <h2 className="mp-h">{d.nav.menuQuick}</h2>
            <ul className="mp-grid">{MORE_MENU.quick.map((q) => item(q.route, q.icon, d.nav[q.route as "markets"], featureFor(q.route)?.desc))}</ul>
          </section>
        )}
        <section>
          <h2 className="mp-h">{d.nav.menuFeatures}</h2>
          <ul className="mp-grid">{MORE_MENU.features.map((q) => { const f = featureFor(q.route); return item(q.route, q.icon, f?.name ?? q.route, f?.desc); })}</ul>
        </section>
        <section>
          <h2 className="mp-h">{d.nav.menuAccount}</h2>
          <ul className="mp-grid mp-grid-small">
            {MORE_MENU.account.map((q) => {
              const title = q.route === "overview"
                ? d.nav.backToOverview
                : q.route === "system"
                  ? d.routes.system.title
                  : d.more[q.route.slice(5) as "settings"].title;
              const desc = q.route === "system" ? "API health, consents & encrypted vault" : undefined;
              return item(q.route, q.icon, title, desc);
            })}
          </ul>
          <Link href="/app/more/home" className="link mp-all">{d.nav.allFeatures} →</Link>
        </section>
      </div>
    </div>
  );
}
