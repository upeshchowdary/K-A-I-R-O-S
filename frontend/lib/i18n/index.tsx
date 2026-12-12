"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { en, type Dict } from "./en";
import { te } from "./te";
import { hi } from "./hi";
import { LOCALE_COOKIE, isLocale, type Locale, type DeepPartial } from "./types";

function merge<T>(base: T, over: DeepPartial<T> | undefined): T {
  if (!over || typeof base !== "object" || base === null) return (over as T) ?? base;
  const out: Record<string, unknown> = { ...(base as Record<string, unknown>) };
  for (const [k, v] of Object.entries(over as Record<string, unknown>)) {
    const b = (base as Record<string, unknown>)[k];
    out[k] = typeof b === "object" && b !== null ? merge(b, v as DeepPartial<typeof b>) : v ?? b;
  }
  return out as T;
}

const DICTS: Record<Locale, Dict> = { en, te: merge<Dict>(en, te), hi: merge<Dict>(en, hi) };

/** Simple `{name}` interpolation. Values must be pre-formatted (numbers/units via lib/format). */
export function fmt(s: string, vars: Record<string, string | number>): string {
  return s.replace(/\{(\w+)\}/g, (_, k: string) => String(vars[k] ?? `{${k}}`));
}

interface I18n { locale: Locale; d: Dict; setLocale: (l: Locale) => void }
const Ctx = createContext<I18n | null>(null);

export function I18nProvider({ initial, children }: { initial: Locale; children: ReactNode }) {
  const [locale, setLocaleState] = useState<Locale>(initial === "en" ? "en" : "en");
  const setLocale = useCallback((l: Locale) => {
    const next: Locale = l === "en" ? "en" : "en";
    setLocaleState(next);
    document.cookie = `${LOCALE_COOKIE}=${next}; path=/; max-age=31536000; samesite=lax`;
    try { localStorage.setItem(LOCALE_COOKIE, next); } catch { /* storage unavailable: cookie still set */ }
  }, []);
  useEffect(() => { document.documentElement.lang = locale; }, [locale]);
  const value = useMemo(() => ({ locale, d: DICTS[locale], setLocale }), [locale, setLocale]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error("useI18n outside I18nProvider");
  return v;
}

export { isLocale, type Locale };
export const dictFor = (l: Locale): Dict => DICTS[l];
