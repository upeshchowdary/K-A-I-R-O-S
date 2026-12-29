"use client";
import { catchError } from "next/error";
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

/** A scene that breaks leaves its place empty; the story around it goes on. */
const Safe = catchError(function Gap() { return <section className="g-stage" aria-hidden="true" />; });

export function Overview() {
  useSmoothScroll(); useRest();
  return (
    <>
      <a className="g-skip" href="#board">Skip the story</a>
      <Header />
      <main>
        <Safe><Film /></Safe><Safe><Crops /></Safe><Safe><Winnow /></Safe><Safe><Delta /></Safe><Safe><Leaf /></Safe><Safe><Market /></Safe><Safe><Ledger /></Safe><Safe><Board /></Safe><Safe><Close /></Safe>
      </main>
    </>
  );
}
