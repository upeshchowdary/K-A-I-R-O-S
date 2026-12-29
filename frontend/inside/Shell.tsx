"use client";
/** Every inside page stands in the same frame. The map fills it to the edges. */
import { MotionConfig } from "motion/react";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";
import { Frame } from "./desk/Frame";
import { AskPanel } from "./help/AskPanel";
import { BookKeeper } from "./help/Book";
import { Comfort, useStill } from "./help/Comfort";
import { MineKeeper } from "./help/Mine";
import { Toast } from "./kit";
import { LandKeeper } from "./land/Keeper";

export function Shell({ children }: { children: ReactNode }) {
  const full = usePathname() === "/app/maps";
  const still = useStill();
  return <MotionConfig reducedMotion={still ? "always" : "user"}><Comfort /><Frame full={full}>{children}</Frame><AskPanel /><Toast /><BookKeeper /><MineKeeper /><LandKeeper /></MotionConfig>;
}
