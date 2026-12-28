"use client";
import { useSmoothScroll } from "./lib/stage";
import { useRest } from "./lib/rest";
import { Header } from "./Header";
import { Film } from "./sections/film/Film";
import { Crops } from "./sections/crops/Crops";
import { Winnow } from "./sections/winnow/Winnow";
import { Delta } from "./sections/delta/Delta";
import { Leaf } from "./sections/leaf/Leaf";
import { Market } from "./sections/market/Market";
import { Ledger } from "./sections/ledger/Ledger";
import { Board } from "./sections/board/Board";
import { Close } from "./sections/close/Close";

export function Overview() {
  useSmoothScroll(); useRest();
  return (
    <>
      <a className="g-skip" href="#board">Skip the story</a>
      <Header />
      <main>
        <Film /><Crops /><Winnow /><Delta /><Leaf /><Market /><Ledger /><Board /><Close />
      </main>
    </>
  );
}
