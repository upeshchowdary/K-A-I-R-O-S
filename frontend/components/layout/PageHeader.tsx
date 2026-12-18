"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useI18n } from "@/lib/i18n";
import { matchRoute, ROUTE_BY_ID, SECTION_TABS, type RouteId } from "@/lib/route-map";

/**
 * Title + one orienting sentence + primary action top-right (desktop) / below heading (mobile).
 * Breadcrumbs derive from the typed route map; document.title stays route-specific.
 */
export function PageHeader({ title, intro, actions, crumbs, children }: {
  title?: string; intro?: string; actions?: ReactNode; crumbs?: { label: string; href?: string }[]; children?: ReactNode;
}) {
  const { d } = useI18n();
  const pathname = usePathname() ?? "";
  const m = matchRoute(pathname);
  const id = m?.def.id as RouteId | undefined;
  const r = id ? d.routes[id] : undefined;
  const t = title ?? r?.title ?? "";
  useEffect(() => { if (t) document.title = `${t} · KAIROS demo`; }, [t]);

  const autoCrumbs: { label: string; href?: string }[] = [];
  let p = m?.def.parent;
  while (p) {
    const def = ROUTE_BY_ID[p as RouteId];
    autoCrumbs.unshift({ label: d.routes[p as RouteId].title, href: def.path });
    p = def.parent;
  }
  const tabs = m ? SECTION_TABS[m.def.group] : undefined;
  const onTab = !!id && !!tabs?.includes(id);
  const list = crumbs ?? (onTab ? [] : autoCrumbs);
  return (
    <div className="ph wrap">
      {list.length > 0 && (
        <nav aria-label={d.common.breadcrumb}>
          <ol className="ph-crumbs">
            {list.map((c, i) => <li key={i}>{c.href ? <Link href={c.href}>{c.label}</Link> : c.label}</li>)}
            <li aria-current="page">{t}</li>
          </ol>
        </nav>
      )}
      <div className="ph-row">
        <div style={{ minWidth: 0, flex: "1 1 420px" }}>
          <h1 data-long={t.length > 22 || undefined}>{t}</h1>
          {(intro ?? r?.intro) && <p className="ph-intro">{intro ?? r?.intro}</p>}
        </div>
        {actions && <div className="ph-actions">{actions}</div>}
      </div>
      {onTab && tabs && (
        <nav aria-label={d.nav.sectionPages} className="ph-tabs">
          <ul>
            {tabs.map((t, i) => (
              <li key={t}>
                <Link href={ROUTE_BY_ID[t].path} aria-current={t === id ? "page" : undefined}>{i === 0 ? d.nav.overview : d.routes[t].title}</Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      {children}
    </div>
  );
}
