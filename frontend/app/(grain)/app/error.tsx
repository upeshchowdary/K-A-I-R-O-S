"use client";
import { useEffect } from "react";
import { Button, ButtonLink, PageHead } from "@/inside/kit";
import { useI18n } from "@/lib/i18n";

/** A farm page that broke. The menu stays. It is loaded anew, because after a new version of the site the pieces an open page asks for are gone. */
export default function Broke({ error }: { error: unknown }) {
  const { broke, gone } = useI18n().d.inside.help;
  useEffect(() => { console.error(error); }, [error]);
  return <PageHead title={broke.title} note={broke.note}><ButtonLink href="/app/today">{gone.today}</ButtonLink><Button look="main" onClick={() => location.reload()}>{broke.again}</Button></PageHead>;
}
