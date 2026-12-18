"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useRef, useState } from "react";
import { PlusCircle, Search, ShieldCheck, Sprout } from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { useI18n } from "@/lib/i18n";
import { ROUTES, type RouteDef } from "@/lib/route-map";

type Entry = { href: string; title: string; sub: string; hay: string };

/** Local, predictable search across every route, feature and backend workflow (English). */
export function SearchDialog({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const { d } = useI18n();
  const router = useRouter();
  const [q, setQ] = useState("");
  const [hl, setHl] = useState(0);
  const input = useRef<HTMLInputElement>(null);

  const index: Entry[] = useMemo(() => {
    return (ROUTES as readonly RouteDef[]).flatMap((r) => {
      const paths = r.id === "moreSection" ? ["/app/more/home", "/app/more/notifications", "/app/more/settings", "/app/more/help"] : [r.seeded?.[0] ?? r.path];
      return paths.map((href) => {
        const sec = href.startsWith("/app/more/") ? (href.split("/")[3] as "home") : null;
        const title = sec ? d.more[sec].title : d.routes[r.id as keyof typeof d.routes].title;
        const sub = sec ? d.more[sec].intro : d.routes[r.id as keyof typeof d.routes].intro;
        const feats = r.features.map((f) => `${d.features[f].name} ${d.features[f].long}`).join(" ");
        return { href, title, sub, hay: [title, sub, feats, (r.keywords ?? []).join(" ")].join(" ").toLowerCase() };
      });
    });
  }, [d]);

  const results = useMemo(() => {
    const terms = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    if (!terms.length) {
      return index.filter((e) => [
        "/app/today", "/app/maps", "/app/markets", "/app/money", "/app/inputs/check",
        "/app/schemes", "/app/ask", "/app/actions", "/app/system",
      ].includes(e.href));
    }
    return index.filter((e) => terms.every((t) => e.hay.includes(t))).slice(0, 12);
  }, [q, index]);

  const go = (href: string) => { onOpenChange(false); setQ(""); router.push(href); };

  return (
    <Dialog open={open} onOpenChange={(o) => { onOpenChange(o); if (!o) setQ(""); }} title={d.nav.search} size="md" initialFocus={() => input.current}>
      <div className="srch-input">
        <Search aria-hidden width={20} />
        <input
          ref={input}
          value={q}
          onChange={(e) => { setQ(e.target.value); setHl(0); }}
          placeholder={d.nav.searchPlaceholder}
          aria-label={d.nav.searchPlaceholder}
          aria-controls="srch-results"
          aria-activedescendant={results[hl] ? `sr-${hl}` : undefined}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setHl((h) => Math.min(h + 1, results.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setHl((h) => Math.max(h - 1, 0)); }
            if (e.key === "Enter" && results[hl]) { e.preventDefault(); go(results[hl].href); }
          }}
        />
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6, marginTop: 10 }}>
        <button type="button" className="chip" onClick={() => go("/app/money/entries/new")}><PlusCircle aria-hidden width={14} /> Add entry</button>
        <button type="button" className="chip" onClick={() => go("/app/farm/scenarios/new")}><Sprout aria-hidden width={14} /> Compare plans</button>
        <button type="button" className="chip" onClick={() => go("/app/system")}><ShieldCheck aria-hidden width={14} /> System &amp; vault</button>
      </div>
      <p className="meta" style={{ marginTop: 8 }}>{d.nav.searchHint}</p>
      {results.length === 0 ? <p role="status" style={{ marginTop: 16 }}>{d.nav.searchNoResults}</p> : (
        <ul id="srch-results" className="srch-list" role="listbox" aria-label={d.nav.search}>
          {results.map((r, i) => (
            <li key={r.href} id={`sr-${i}`} role="option" aria-selected={i === hl}>
              <Link href={r.href} data-hl={i === hl || undefined} onClick={(e) => { e.preventDefault(); go(r.href); }}>
                <span><span className="t">{r.title}</span><br /><span className="s">{r.sub}</span></span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
