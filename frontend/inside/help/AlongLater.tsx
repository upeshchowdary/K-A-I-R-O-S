"use client";
/** Loads the small chat only for someone who has used it in this window: a first visit to the front page downloads none of it. */
import dynamic from "next/dynamic";
import { useSyncExternalStore } from "react";

const Along = dynamic(() => import("./Along"), { ssr: false });
const never = () => () => {};
const used = () => { try { return !!sessionStorage.getItem("kairos-assistant-session"); } catch { return false; } };
export function AlongLater() { return useSyncExternalStore(never, used, () => false) ? <Along /> : null; }
