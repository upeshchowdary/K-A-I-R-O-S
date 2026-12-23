"use client";
import dynamic from "next/dynamic";
import { useSmoothScroll } from "./lib/stage";
const SCENES: Record<string, React.ComponentType> = {
  field: dynamic(() => import("./app/stage/FieldBench").then((m) => m.FieldBench)),
  film: dynamic(() => import("./sections/film/Film").then((m) => m.Film)), crops: dynamic(() => import("./sections/crops/Crops").then((m) => m.Crops)), winnow: dynamic(() => import("./sections/winnow/Winnow").then((m) => m.Winnow)),
  delta: dynamic(() => import("./sections/delta/Delta").then((m) => m.Delta)), leaf: dynamic(() => import("./sections/leaf/Leaf").then((m) => m.Leaf)),
  market: dynamic(() => import("./sections/market/Market").then((m) => m.Market)), ledger: dynamic(() => import("./sections/ledger/Ledger").then((m) => m.Ledger)),
  board: dynamic(() => import("./sections/board/Board").then((m) => m.Board)), close: dynamic(() => import("./sections/close/Close").then((m) => m.Close)),
};
export function SceneBench({ id }: { id: string }) {
  useSmoothScroll();
  const Scene = SCENES[id];
  return <main>{Scene ? <Scene /> : null}</main>;
}
