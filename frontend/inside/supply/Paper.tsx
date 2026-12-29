"use client";
/** The sample bills and labels, drawn once. The whole sheet, a small copy for the pile and the strip beside each line are the same drawing seen through different windows. */
import { motion } from "motion/react";
import { useId } from "react";
import { formatMoney, type Paise } from "@/lib/format";
import { useI18n } from "@/lib/i18n";
import { shortDay } from "../words";
import type { Bill } from "./data";
import s from "./paper.module.css";

export const LINES = ["product", "pack", "qty", "price", "delivery", "seller", "date", "invoice"] as const;
export type LineKey = (typeof LINES)[number];
type Box = [x: number, y: number, w: number, h: number];
/** Where each line stands on the sheet. */
const ON_BILL: Record<LineKey, Box> = { seller: [22, 24, 316, 34], invoice: [22, 92, 140, 28], date: [214, 92, 124, 28], product: [22, 160, 196, 28], pack: [22, 188, 96, 28], qty: [120, 188, 60, 28], price: [228, 160, 110, 28], delivery: [22, 226, 316, 28] };
const ON_LABEL: Partial<Record<LineKey, Box>> = { product: [40, 78, 280, 52], pack: [40, 306, 140, 34], price: [196, 306, 124, 34] };
/** The strip beside a line shows only the words that matter, so they are large enough to read. */
const CUT: Partial<Record<LineKey, Box>> = { seller: [84, 26, 192, 30], delivery: [228, 226, 110, 28], product: [22, 160, 170, 26], price: [244, 160, 94, 28], pack: [22, 188, 88, 28], qty: [116, 188, 88, 28] };
export const place = (b: Pick<Bill, "kind">, k: LineKey) => (b.kind === "receipt" ? ON_BILL : ON_LABEL)[k] ?? null;
const EDGE = (() => { let p = "M10 14"; for (let x = 10; x < 350; x += 10) p += `L${x + 5} 8L${x + 10} 14`; p += "V416"; for (let x = 350; x > 10; x -= 10) p += `L${x - 5} 422L${x - 10} 416`; return `${p}Z`; })();

/** `part` shows one line only; `on` moves the marker to a line. */
export function Paper({ bill: b, part, on, low = [] }: { bill: Bill; part?: LineKey; on?: LineKey | null; low?: string[] }) {
  const { d } = useI18n(), t = d.inside.supply.bills.paper, id = useId();
  const box = part ? (b.kind === "receipt" && CUT[part]) || place(b, part) : null, mark = on ? place(b, on) : null;
  const v = (k: LineKey) => b.fields.find((f) => f.key === k)?.value ?? "", rs = (p: number) => formatMoney(p as Paise, "en", { exact: true }).replace("₹", "");
  const blur = low.includes("pack") ? { filter: `url(#${id}b)` } : undefined;
  const view = box ? `${box[0] - 6} ${box[1] - 3} ${box[2] + 12} ${box[3] + 6}` : "0 0 360 430";
  return (
    <svg className={s.paper} data-part={part ? "" : undefined} viewBox={view} preserveAspectRatio={part ? "xMinYMid meet" : "xMidYMid meet"} aria-hidden="true">
      <defs><filter id={`${id}b`} x="-20%" y="-40%" width="140%" height="180%"><feGaussianBlur stdDeviation="1.500 .5" /></filter><linearGradient id={`${id}p`} x2="1" y2="1"><stop offset="0" stopColor="#fffef9" /><stop offset="1" stopColor="#faf5e6" /></linearGradient></defs>
      {b.kind === "receipt" ? (
        <g className={s.ink}>
          <path d={EDGE} fill={`url(#${id}p)`} />
          <g className={s.print}><text x="180" y="47" textAnchor="middle" className={s.shop}>{v("seller")}</text><text x="180" y="72" textAnchor="middle" className={s.small}>{t.cash}</text><path d="M22 84H338M22 126H338M22 152H338M22 262H338M22 298H338M22 301H338" /><path d="M224 126V262" /><text x="28" y="143" className={s.small}>{t.what}</text><text x="332" y="143" textAnchor="end" className={s.small}>{t.amount}</text><text x="28" y="284" className={s.strong}>{t.total}</text><text x="28" y="330" className={s.small}>{t.sold}</text><text x="332" y="392" textAnchor="end" className={s.small}>{t.sign}</text></g>
          <text x="28" y="111">{t.no} {v("invoice")}</text><text x="332" y="111" textAnchor="end">{shortDay(b.date)} {b.date.slice(0, 4)}</text>
          <text x="28" y="179">{v("product")}</text><text x="332" y="179" textAnchor="end">{rs(b.price)}</text>
          <g style={blur}><text x="28" y="207">{v("pack")}</text></g>{blur && <path d="M50 196c14-9 34-5 40 3s-6 14-22 13-30-8-18-16Z" fill="#4a4a78" opacity=".2" />}<text x="124" y="207">x {v("qty")}</text>
          <text x="28" y="245">{t.delivery}</text><text x="332" y="245" textAnchor="end">{rs(b.delivery)}</text>
          <g style={low.includes("price") ? { filter: `url(#${id}b)` } : undefined}><text x="332" y="285" textAnchor="end" className={s.sum}>{rs(b.price + b.delivery)}</text></g>
          <path className={s.pen} d="M246 366c8-22 16-24 14-6s-10 20-4 6 18-20 16-4 8 6 12-4 6 12 14 2 10-6 24-8" />
          {low.includes("price") && <path d="M10 270L350 262" stroke="#0b2a1b" strokeOpacity=".12" strokeWidth="3" />}
        </g>
      ) : (
        <g className={s.ink}>
          <rect x="16" y="12" width="328" height="406" rx="18" fill="#fff" stroke="#cfd9d3" /><path d="M16 30a18 18 0 0 1 18-18H326a18 18 0 0 1 18 18V62H16Z" fill={b.productId === "prd-unknown" ? "#3f6fb5" : "#1d6b45"} /><text x="40" y="44" className={s.kind}>{t.kinds[b.productId] ?? ""}</text>
          <g style={low.includes("product") ? { filter: `url(#${id}b)` } : undefined}><text x="40" y="114" className={s.name}>{v("product")}</text></g>
          <g className={s.bars}>{[150, 166, 182, 198, 222, 238, 254, 270].map((y, i) => <path key={y} d={`M40 ${y}H${[318, 296, 310, 220, 314, 288, 306, 180][i]}`} />)}</g>
          <path d="M40 296H320M40 348H320" stroke="#cfd9d3" />
          <text x="44" y="330" className={s.net}>{v("pack") || "- - -"}</text><text x="316" y="330" textAnchor="end" className={s.net}>₹{rs(b.price)}</text>
          <path d="M180 360l26 26-26 26-26-26Z" fill={b.productId === "prd-unknown" ? "#e2b93b" : "#3c8f52"} /><path d="M154 386h52" stroke="#fff" strokeWidth="2" />
        </g>
      )}
      <text x="180" y={b.kind === "receipt" ? 374 : 230} textAnchor="middle" className={s.sample} transform={`rotate(-14 180 ${b.kind === "receipt" ? 374 : 230})`}>{t.sample}</text>
      {mark && <motion.rect className={s.mark} rx="5" initial={false} animate={{ x: mark[0] - 3, y: mark[1], width: mark[2] + 6, height: mark[3] }} transition={{ type: "spring", stiffness: 420, damping: 38 }} />}
    </svg>
  );
}
