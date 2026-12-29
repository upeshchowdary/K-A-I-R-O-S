"use client";
/** What changed, and where do I go? The most urgent first. Every notice is one standing line; it lies down once it is read. */
import { Check, CheckCheck, MailOpen } from "lucide-react";
import Link from "@/inside/Link";
import { useState } from "react";
import { useDaysAhead, useHours } from "@/inside/desk/data";
import { Badge, Button, Empty, Ghost, Note, PageHead, Panel, say, Tabs, Tile } from "@/inside/kit";
import { usePageControl } from "@/lib/assistant/store";
import { useI18n } from "@/lib/i18n";
import { useOwnFarm } from "../land/own";
import { useDemo, useHydrated } from "@/lib/store";
import { fill } from "../words";
import { useNotices, usePriceNotice, type Notice, type Part } from "./notices";
import s from "./more.module.css";

export function News() {
  const { d } = useI18n(), isOwn = useOwnFarm(), ready = useHydrated();
  const t = d.inside.help.more.news;
  const read = useDemo((x) => x.readNotifications), set = useDemo((x) => x.set);
  const farm = useNotices(), price = usePriceNotice(), sky = useHours(), { days } = useDaysAhead();
  const [view, setView] = useState<"all" | "unread">("all");
  const all: Notice[] = price.notice ? [...farm, price.notice] : farm;
  const isNew = (x: Notice) => !read.includes(x.id);
  // only the notices that still exist are kept, so the list on the phone does not grow for ever
  const put = (ids: string[]) => { const there = new Set(all.map((x) => x.id)); set("readNotifications", [...new Set(ids)].filter((x) => there.has(x))); };
  const mark = (x: Notice) => put([...read, x.id]);
  const everything = () => { const old = read; put(all.map((x) => x.id)); say(t.allRead, () => set("readNotifications", old)); };
  usePageControl("notifications", (patch) => { if (patch.filter === "all" || patch.filter === "unread") setView(patch.filter); if (patch.markAllRead === true) everything(); });
  const need = all.filter((x) => x.part !== "know").length, unread = all.filter(isNew).length, shown = all.filter((x) => view === "all" || isNew(x));
  const waiting = (!days.length && sky.status === "loading") || price.status === "loading";
  if (!ready) return <><PageHead title={d.inside.help.more.home.pages.notifications![0]} note={t.note} /><Ghost h="30rem" /></>; // the page as it is sent must not name the sample's worries on somebody's own farm
  return (
    <>
      <PageHead title={need === 0 ? t.titleNone : need === 1 ? t.titleOne : fill(t.title, { n: need })} note={t.note}>{unread > 0 && <Button icon={CheckCheck} onClick={everything}>{t.readAll}</Button>}</PageHead>
      <div className={s.strip}>
        <span className={s.stand} role="img" aria-label={fill(t.line, { unread, n: all.length })}>{all.map((x) => <i key={x.id} data-new={isNew(x) || undefined} data-tint={x.tint} />)}</span>
        <p aria-hidden="true">{fill(t.line, { unread, n: all.length })}</p>
        <Tabs name={t.view} items={(["all", "unread"] as const).map((id) => ({ id, label: t.views[id] }))} on={view} set={setView} />
      </div>
      {shown.length === 0 && <div className={s.card}><Empty icon={MailOpen} title={t.empty} note={t.emptyNote} /></div>}
      <div className={s.news}>
        {(["now", "week", "know"] as Part[]).map((p) => {
          const rows = shown.filter((x) => x.part === p);
          return rows.length > 0 && (
            <Panel key={p} id={`part-${p}`} title={t.parts[p]} flush>
              <ul className={s.rows}>
                {rows.map((x) => (
                  <li key={x.id} data-new={isNew(x) || undefined}>
                    <Link href={x.href} onClick={() => mark(x)}><Tile icon={x.icon} tint={x.tint} /><span><strong>{x.title}{isNew(x) && <span className="sr">, {t.new}</span>}</strong><small>{x.note}</small></span>{x.tag && <Badge tone={x.tint === "red" ? "bad" : p === "now" ? "warn" : "plain"}>{x.tag}</Badge>}</Link>
                    {isNew(x) ? <button type="button" aria-label={fill(t.read, { what: x.title })} title={fill(t.read, { what: x.title })} onClick={() => mark(x)}><Check size={18} aria-hidden="true" /></button> : <span className={s.gap} />}
                  </li>
                ))}
              </ul>
            </Panel>
          );
        })}
      </div>
      {waiting && <p className={s.quiet} role="status">{t.wait}</p>}
      {sky.status === "error" && !days.length && <Note tone="warn"><p>{t.noWeather}</p><Button look="plain" onClick={sky.reload}>{t.again}</Button></Note>}
      {price.status === "error" && !price.notice && <Note tone="warn"><p>{t.noPrice}</p><Button look="plain" onClick={price.reload}>{t.again}</Button></Note>}
      {!isOwn && <p className={s.quiet}>{t.noteSample}</p>}
    </>
  );
}
