"use client";
import { useSmoothScroll } from "./lib/stage";
import { Header } from "./Header";
import { Film } from "./sections/film/Film";
import { Winnow } from "./sections/winnow/Winnow";
import { Delta } from "./sections/delta/Delta";
import { Season } from "./sections/season/Season";
import { Market } from "./sections/market/Market";
import { Ledger } from "./sections/ledger/Ledger";
import { Board } from "./sections/board/Board";
import { Close } from "./sections/close/Close";

export function Overview() {
  useSmoothScroll();
  return (
    <>
      <a className="g-skip" href="#board">Skip the story</a>
      <Header />
      <main>
        <Film /><Winnow /><Delta /><Season /><Market /><Ledger /><Board /><Close />
      </main>
    </>
  );
}
