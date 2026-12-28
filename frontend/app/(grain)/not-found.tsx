import Link from "next/link";
import { Arrow } from "@/grain/ui";
import s from "./not-found.module.css";
export default function NotFound() {
  return (
    <main className={s.lost}>
      <picture><source media="(max-width: 760px), (max-aspect-ratio: 4/5)" srcSet="/grain/dawn/tall.webp" /><img src="/grain/dawn/wide.webp" alt="" /></picture>
      <div><h1 className="g-title">Nothing grows at this address.</h1><p className="g-lead">The page may have moved, or the link has a mistake in it.</p>
        <p className={s.ways}><a className="g-btn is-light" href="/sign-in">Sign in <Arrow /></a><Link href="/">Go to the overview</Link></p></div>
    </main>
  );
}
