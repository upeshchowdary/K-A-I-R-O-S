"use client";
/**
 * The link of the farm pages. A page's code and content are fetched when a hand, a finger or the keyboard comes to its link, which is a moment before it is pressed:
 * the page is there when it is asked for, and nobody downloads thirty pages they will not open. The main pages are fetched anyway once the page is at rest (desk/Frame.tsx).
 */
import NextLink from "next/link";
import { useState, type ComponentProps } from "react";

export default function Link({ prefetch, onPointerEnter, onTouchStart, onFocus, ...p }: ComponentProps<typeof NextLink>) {
  const [soon, setSoon] = useState(false);
  return <NextLink {...p} prefetch={soon && prefetch !== false} onPointerEnter={(e) => { setSoon(true); onPointerEnter?.(e); }} onTouchStart={(e) => { setSoon(true); onTouchStart?.(e); }} onFocus={(e) => { setSoon(true); onFocus?.(e); }} />;
}
