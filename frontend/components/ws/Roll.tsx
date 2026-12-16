"use client";
import NumberFlow from "@number-flow/react";
import { useMotion } from "@/components/layout/Prefs";
import { Money } from "@/components/ui/primitives";
import type { Paise } from "@/lib/format";

const INR = { style: "currency", currency: "INR", maximumFractionDigits: 0 } as const;
const TIMING = { duration: 700, easing: "cubic-bezier(0.22, 1, 0.36, 1)" };

/** A headline amount whose digits roll when the value changes. The first paint is always the true figure. */
export function RollMoney({ value }: { value: Paise | null | undefined }) {
  const full = useMotion() === "full";
  // missing or part-rupee amounts keep the exact formatter
  if (value === null || value === undefined || value % 100 !== 0) return <Money value={value} />;
  return <NumberFlow className="num roll" value={value / 100} locales="en-IN" format={INR} animated={full} transformTiming={TIMING} spinTiming={TIMING} />;
}

export function RollNumber({ value, digits = 0 }: { value: number; digits?: number }) {
  const full = useMotion() === "full";
  return <NumberFlow className="num roll" value={Number(value.toFixed(digits))} locales="en-IN" format={{ maximumFractionDigits: digits }} animated={full} transformTiming={TIMING} spinTiming={TIMING} />;
}
