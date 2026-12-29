"use client";
/** Who is signed in, asked once for each page load; and, at once and without asking, whether this browser holds somebody's own things or the demo's. */
import { useSyncExternalStore } from "react";
import { DEMO_OWNER, ownerNow } from "./device";

export interface Me { id: string; name: string; email: string }
/** `me` null: nobody. `sure` false: the site did not answer, so nothing may be concluded, and the next to ask asks again. */
let asked: Promise<{ me: Me | null; sure: boolean }> | null = null;
export const who = () => (asked ??= import("@/lib/auth/client").then(({ auth }) => auth.getSession()).then(({ data, error }) => ({ me: data ? { id: data.user.id, name: data.user.name, email: data.user.email } : null, sure: !error })).catch(() => ({ me: null, sure: false })).then((r) => { if (!r.sure) asked = null; return r; }));

const never = () => () => {};
export const isMine = () => { const o = ownerNow(); return o !== null && o !== DEMO_OWNER; };
/** True when the pages show an account's own farm. It cannot change without a new page load. */
export const useIsMine = () => useSyncExternalStore(never, isMine, () => false);
