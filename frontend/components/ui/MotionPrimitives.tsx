"use client";
/**
 * Shared Motion & Tactile Interaction Primitives.
 * Built over Motion + GSAP + Lenis with strict reduced-motion & fine-pointer gating.
 */
import Link from "next/link";
import { useEffect, useRef, useState, type MouseEvent, type ReactNode } from "react";
import { gsap } from "gsap";
import { ScrollTrigger } from "gsap/ScrollTrigger";
import Lenis from "lenis";
import { motion } from "motion/react";
import { Check, Loader2 } from "lucide-react";
import { useMotion } from "@/components/layout/Prefs";
import { holdLenis } from "@/grain/lib/stage";

gsap.registerPlugin(ScrollTrigger);

/**
 * Sets `--rx` / `--ry` on pointer move & click for fluid radial ink feedback, plus optional
 * GSAP magnetic attraction on hero/primary interactive CTAs.
 */
function attachTactileEvents<T extends HTMLElement>(
  el: T | null,
  enableMagnetic: boolean,
  fullMotion: boolean,
): () => void {
  if (!el || !enableMagnetic || !fullMotion) return () => {};
  if (typeof window !== "undefined" && !window.matchMedia("(pointer: fine)").matches) return () => {};
  const xTo = gsap.quickTo(el, "x", { duration: 0.35, ease: "power3.out" });
  const yTo = gsap.quickTo(el, "y", { duration: 0.35, ease: "power3.out" });

  const onMove = (e: globalThis.MouseEvent) => {
    const r = el.getBoundingClientRect();
    const dx = e.clientX - (r.left + r.width / 2);
    const dy = e.clientY - (r.top + r.height / 2);
    el.style.setProperty("--rx", `${e.clientX - r.left}px`);
    el.style.setProperty("--ry", `${e.clientY - r.top}px`);
    xTo(dx * 0.16);
    yTo(dy * 0.22);
  };
  const onLeave = () => {
    xTo(0);
    yTo(0);
  };
  el.addEventListener("mousemove", onMove);
  el.addEventListener("mouseleave", onLeave);
  return () => {
    el.removeEventListener("mousemove", onMove);
    el.removeEventListener("mouseleave", onLeave);
    xTo(0);
    yTo(0);
  };
}

export interface TactileButtonProps {
  children: ReactNode;
  variant?: "primary" | "secondary" | "quiet" | "danger" | "light" | "ghost-light";
  size?: "md" | "sm" | "lg";
  href?: string;
  onClick?: (e: MouseEvent<HTMLButtonElement | HTMLAnchorElement>) => void;
  type?: "button" | "submit" | "reset";
  disabled?: boolean;
  busy?: boolean;
  done?: boolean;
  magnetic?: boolean;
  /** @deprecated kept for call-site compatibility; the corner-bracket style was removed in the redesign. */
  tactical?: boolean;
  className?: string;
  ariaLabel?: string;
  ariaDescribedBy?: string;
  title?: string;
}

export function TactileButton({
  children,
  variant = "primary",
  size = "md",
  href,
  onClick,
  type = "button",
  disabled,
  busy,
  done,
  magnetic = false,
  className = "",
  ariaLabel,
  ariaDescribedBy,
  title,
}: TactileButtonProps) {
  const pref = useMotion();
  const full = pref === "full";
  const btnRef = useRef<HTMLButtonElement | HTMLAnchorElement>(null);

  useEffect(() => {
    return attachTactileEvents(btnRef.current, magnetic && !disabled, full);
  }, [magnetic, disabled, full]);

  const setOrigin = (e: MouseEvent<HTMLElement>) => {
    const r = e.currentTarget.getBoundingClientRect();
    e.currentTarget.style.setProperty("--rx", `${e.clientX - r.left}px`);
    e.currentTarget.style.setProperty("--ry", `${e.clientY - r.top}px`);
  };

  const cls = [
    "btn",
    `btn-${variant}`,
    size === "sm" ? "btn-sm" : size === "lg" ? "btn-lg" : "",
    className,
  ]
    .filter(Boolean)
    .join(" ");

  const inner = (
    <>
      {busy ? <Loader2 className="animate-spin" aria-hidden width={17} height={17} /> : done ? <Check aria-hidden width={17} height={17} /> : null}
      <span className="btn-content">{children}</span>
    </>
  );

  if (href && !disabled) {
    // out to the farm pages is a real page load, opened ahead while the hand rests on the button (app/(grain)/layout.tsx)
    const To = /^\/(app|sign-in)/.test(href) ? "a" : Link;
    return (
      <To
        data-soon={href.startsWith("/app") ? "" : undefined}
        ref={btnRef as React.RefObject<HTMLAnchorElement>}
        href={href}
        className={cls}
        aria-label={ariaLabel}
        title={title}
        onMouseDown={setOrigin}
        onPointerEnter={setOrigin}
        onClick={onClick as (e: MouseEvent<HTMLAnchorElement>) => void}
      >
        {inner}
      </To>
    );
  }

  return (
    <button
      ref={btnRef as React.RefObject<HTMLButtonElement>}
      type={type}
      className={cls}
      disabled={disabled || busy}
      aria-busy={busy || undefined}
      aria-label={ariaLabel}
      aria-describedby={ariaDescribedBy}
      title={title}
      onMouseDown={setOrigin}
      onPointerEnter={setOrigin}
      onClick={onClick as (e: MouseEvent<HTMLButtonElement>) => void}
    >
      {inner}
    </button>
  );
}

/** Lenis smooth-scroll host synced with GSAP ScrollTrigger on marketing/public pages (fine pointer + full motion only). */
export function SmoothScroll() {
  const pref = useMotion();
  useEffect(() => {
    if (pref !== "full") return;
    if (typeof window === "undefined" || !window.matchMedia("(pointer: fine)").matches) return;
    const lenis = new Lenis({ lerp: 0.085, wheelMultiplier: 1, smoothWheel: true, autoRaf: false });
    holdLenis(lenis);
    lenis.on("scroll", ScrollTrigger.update);
    const tick = (time: number) => lenis.raf(time * 1000);
    gsap.ticker.add(tick);
    gsap.ticker.lagSmoothing(0);
    return () => {
      gsap.ticker.remove(tick);
      gsap.ticker.lagSmoothing(500, 33);
      lenis.destroy(); holdLenis(null);
    };
  }, [pref]);
  return null;
}

/** Smooth compositor entrance on scroll (never invisible-by-default on reduced/off motion or SSR). */
export function Reveal({ children, delay = 0, y = 14, className = "" }: { children: ReactNode; delay?: number; y?: number; className?: string }) {
  const pref = useMotion();
  if (pref !== "full") return <div className={className}>{children}</div>;
  return (
    <motion.div
      className={className}
      // rise only: a part-faded start leaves text below the fold at reduced contrast until it is scrolled to
      initial={{ y }}
      whileInView={{ y: 0 }}
      viewport={{ once: true, amount: 0.12 }}
      transition={{ duration: 0.42, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

/** Animated tabular count-up display when visible. */
export function CountUp({ to, suffix = "", prefix = "" }: { to: number; suffix?: string; prefix?: string }) {
  const pref = useMotion();
  const [animVal, setAnimVal] = useState<number | null>(null);
  useEffect(() => {
    if (pref !== "full") return;
    const obj = { v: 0 };
    const tw = gsap.to(obj, {
      v: to,
      duration: 0.85,
      ease: "power2.out",
      onUpdate: () => setAnimVal(Math.round(obj.v)),
    });
    return () => { tw.kill(); };
  }, [to, pref]);
  const val = pref === "full" ? (animVal ?? 0) : to;
  return <span className="num">{prefix}{val.toLocaleString("en-IN")}{suffix}</span>;
}
