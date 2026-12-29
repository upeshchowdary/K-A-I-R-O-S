import type { Metadata } from "next";
import "@/grain/styles/type.css";
import "@/grain/styles/base.css";
import NotFound from "./(grain)/not-found";
export const metadata: Metadata = { title: "Page not found | KAIROS", robots: { index: false } };
/** Any address that no page answers. It is drawn without the site's layout, so it brings its own type and base styles. */
export default function GlobalNotFound() { return <html lang="en"><body><NotFound /></body></html>; }
