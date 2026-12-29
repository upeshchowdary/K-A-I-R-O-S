"use client";
/** In danger: the numbers and the steps, first. Otherwise: how it works in five lines, and where to ask. */
import { MessageCircle, Phone, Siren } from "lucide-react";
import Link from "@/inside/Link";
import { ButtonLink, Item, kit, List, Note, PageHead, Panel } from "@/inside/kit";
import { lt } from "@/lib/demo/types";
import { useI18n } from "@/lib/i18n";
import { practiceById } from "@/lib/knowledge/library";
import { SCHEMES } from "@/lib/schemes/engine";
import { fill } from "../words";
import { Source } from "./Cites";
import s from "./more.module.css";

/** The steps come word for word from the card on safe spraying, so they change only when the card does. */
const CARD = practiceById("kn-pesticide-safety");
const STEP = CARD?.steps.find((x) => /108/.test(x.t));

export function Help() {
  const { d, locale } = useI18n();
  const t = d.inside.help.more.help;
  const lines = SCHEMES.filter((x) => x.helpline);
  return (
    <>
      <PageHead title={t.title} note={t.note} />
      <section className={s.danger} aria-labelledby="danger">
        <h2 id="danger"><Siren size={26} aria-hidden="true" />{t.danger}</h2>
        <div>
          {STEP && <><p><strong>{STEP.when}</strong></p><ol>{STEP.t.split(/(?<=\.)\s+/).map((x) => <li key={x}>{x}</li>)}</ol></>}
          <p className={s.from}>{t.dangerFrom} {CARD && <Link href={`/app/knowledge/${CARD.id}`}>{t.dangerCard}</Link>}</p>
        </div>
        <div className={s.calls}>
          <a href="tel:108"><Phone size={21} aria-hidden="true" />{t.dangerCall}</a>
          <a href="tel:112"><Phone size={21} aria-hidden="true" />{t.dangerAny}</a>
          <p><strong>{t.snake}</strong>{t.snakeNote}</p>
        </div>
      </section>
      <div className={s.settings}>
        <Panel id="how" title={t.how}><ol className={s.how}>{t.lines.map(([a, b]) => <li key={a}><strong>{a}</strong><span>{b}</span></li>)}</ol></Panel>
        <div className={kit.stack}>
          <section className={s.askme}><h2>{t.ask}</h2><p>{t.askNote}</p><ButtonLink look="main" big icon={MessageCircle} href="/app/ask">{t.askButton}</ButtonLink></section>
          {lines.length > 0 && <Panel id="numbers" title={t.numbers} note={t.numbersNote}><ul className={s.numbers}>{lines.map((x) => <li key={x.id}><span><strong>{lt(x.title, locale)}</strong><small>{lt(x.helpline!.text, locale)}</small><Source cites={x.helpline!.cites} about={lt(x.helpline!.text, locale)} /></span><a href={`tel:${x.helpline!.number}`}><Phone size={17} aria-hidden="true" />{fill(t.call, { n: x.helpline!.number })}</a></li>)}</ul></Panel>}
          <Panel id="find" title={t.find} flush><List><Item title={t.findNote} href="/app/more/home" /></List></Panel>
          <Note>{t.officer}</Note>
        </div>
      </div>
    </>
  );
}
