import type { ReactNode } from "react";
import { Prefs } from "@/components/layout/Prefs";
import { AlongLater } from "@/inside/help/AlongLater";
import "@/styles/v2.css";
import "@/grain/styles/site.css";

/** Features and About: their own content and movement, in the overview's typeface, header, buttons and footer. */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return <><Prefs />{children}<AlongLater /></>;
}
