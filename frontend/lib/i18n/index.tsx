"use client";
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useIsMine } from "@/lib/mine/who";
import { wordsForMine } from "./mine";
import { pages, type Words } from "./pages";
import { LOCALE_COOKIE, isLocale, type Locale } from "./types";

interface I18n { locale: Locale; d: Words; setLocale: (l: Locale) => void }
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
  const mine = useIsMine(), value = useMemo(() => ({ locale, d: mine ? wordsForMine(pages) : pages, setLocale }), [locale, setLocale, mine]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useI18n(): I18n {
  const v = useContext(Ctx);
  if (!v) throw new Error("useI18n outside I18nProvider");
  return v;
}

export { fmt } from "./fmt";
export { isLocale, type Locale };
