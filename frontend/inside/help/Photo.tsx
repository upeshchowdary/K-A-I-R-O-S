"use client";
/** A real photograph with its credit, or nothing at all. */
import { useState } from "react";
import { useI18n } from "@/lib/i18n";
import type { Photo as Shot } from "@/lib/knowledge/types";
import { fill } from "../words";
import s from "./know.module.css";

export function Photo({ photo }: { photo: Shot | null }) {
  const { d } = useI18n();
  const [broken, setBroken] = useState(false);
  if (!photo || broken) return null;
  return (
    <figure className={s.photo}>
      {/* eslint-disable-next-line @next/next/no-img-element -- already sized and compressed; no optimiser round trip on slow networks */}
      <img src={photo.src} alt={photo.alt} width={photo.width} height={photo.height} decoding="async" onError={() => setBroken(true)} />
      <figcaption><a href={photo.page} target="_blank" rel="noopener noreferrer">{fill(d.inside.help.know.photo, { credit: photo.credit, licence: photo.licence })}</a></figcaption>
    </figure>
  );
}
