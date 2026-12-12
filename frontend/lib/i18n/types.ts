export type DeepPartial<T> = T extends string ? string : { [K in keyof T]?: DeepPartial<T[K]> };
export type Locale = "en" | "te" | "hi";
export const LOCALES: Locale[] = ["en"]; // English-only build per current workspace direction
export const LOCALE_COOKIE = "kairos_locale";
export const isLocale = (v: unknown): v is Locale => v === "en" || v === "te" || v === "hi";
