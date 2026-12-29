"use client";
import { useI18n } from "@/lib/i18n";
import { fill } from "../words";
import { useUnread } from "./notices";

/** The dot on the bell: there only while a notice has not been read. */
export function Unread() {
  const n = useUnread(), t = useI18n().d.inside.desk.bar;
  return n > 0 ? <><i /><span className="sr">{fill(t.unread, { n })}</span></> : null;
}
