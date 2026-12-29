"use client";
/** Type a few letters, press Enter. It knows every page, also by the words a farmer would use for it ("rain" finds Weather), every field and the yards. */
import { Landmark, Search, Sprout, X } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import { useFields } from "@/grain/app/data";
import { useI18n } from "@/lib/i18n";
import { PAGES } from "../help/places";
import { fill } from "../words";
import { found } from "./find";
import s from "./frame.module.css";

export function Finder({ close }: { close: () => void }) {
  const { d } = useI18n();
  const t = d.inside.desk, more = d.inside.help.more.home;
  const router = useRouter();
  const fields = useFields();
  const [q, setQ] = useState("");
  const [on, setOn] = useState(0);
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { const el = box.current!; if (!el.open) el.showModal(); }, []);
  const rows = useMemo(() => {
    const menu = t.nav as Record<string, string>;
    // a page is called what the menu calls it; the name it has on the page of all pages is found as well
    const pages = PAGES.flatMap((g) => g.items).map(([id, href, icon]) => ({ id, name: menu[id] ?? more.pages[id]![0], also: `${more.pages[id]!.join(" ")} ${more.words[id] ?? ""}`, kind: t.search.page, icon, href }));
    return found([...pages.filter((p) => menu[p.id]), ...pages.filter((p) => !menu[p.id]), ...fields.map((f) => ({ id: f.id, name: f.name.en, also: "", kind: t.search.field, icon: Sprout, href: `/app/farm/fields/${f.id}` })), ...["Guntur", "Tenali", "Ponnur", "Bapatla"].map((y) => ({ id: y, name: y, also: "", kind: t.search.yard, icon: Landmark, href: `/app/markets/mkt-${y.toLowerCase()}` }))], q);
  }, [q, fields, t, more]);
  const go = (i: number) => { const r = rows[i]; if (r) { box.current?.close(); router.push(r.href); } };
  return (
    <dialog ref={box} className={s.finder} aria-label={t.search.open} onClose={close} onClick={(e) => e.target === e.currentTarget && box.current?.close()}>
      <div>
        <div className={s.query}><Search size={20} aria-hidden="true" /><input autoFocus aria-label={t.search.hint} value={q} placeholder={t.search.hint} role="combobox" aria-expanded aria-controls="found" aria-activedescendant={rows[on] ? `found-${on}` : undefined} onChange={(e) => { setQ(e.target.value); setOn(0); }} onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") { e.preventDefault(); e.currentTarget.select(); } if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const next = (on + (e.key === "ArrowDown" ? 1 : rows.length - 1)) % Math.max(1, rows.length); setOn(next); box.current?.querySelector(`#found-${next}`)?.scrollIntoView({ block: "nearest" }); } if (e.key === "Enter") { e.preventDefault(); go(on); } }} /><button type="button" aria-label={t.search.close} onClick={() => box.current?.close()}><X size={18} aria-hidden="true" /></button></div>
        <ul id="found" role="listbox" aria-label={t.search.app}>{rows.map((r, i) => <li key={r.kind + r.id} id={`found-${i}`} role="option" aria-selected={i === on} onPointerMove={() => setOn(i)} onClick={() => go(i)}><r.icon size={18} aria-hidden="true" /><span>{r.name}</span><small>{r.kind}</small></li>)}</ul>
        {!rows.length && <p role="status">{fill(t.search.none, { q })}</p>}
      </div>
    </dialog>
  );
}
