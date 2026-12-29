"use client";
import { useEffect } from "react";
import { broke as t } from "@/lib/i18n/broke";
import s from "./not-found.module.css";

/** A public page that broke, in the look of the page for a wrong address. */
export default function Broke({ error }: { error: unknown }) {
  useEffect(() => { console.error(error); }, [error]);
  return (
    <main className={s.lost}>
      <picture><source media="(max-width: 760px), (max-aspect-ratio: 4/5)" srcSet="/grain/dawn/tall.webp" /><img src="/grain/dawn/wide.webp" alt="" /></picture>
      <div><h1 className="g-title">{t.title}</h1><p className="g-lead">{t.note}</p>
        {/* eslint-disable-next-line @next/next/no-html-link-for-pages -- a real page load leaves the broken page behind */}
        <p className={s.ways}><button type="button" className="g-btn is-light" onClick={() => location.reload()}>{t.again}</button><a href="/">{t.home}</a></p></div>
    </main>
  );
}
