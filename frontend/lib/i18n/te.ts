import type { DeepPartial } from "./types";
import type { Dict } from "./en";
/** Telugu overrides (draft translation — native-speaker review pending). Missing keys fall back to English. */
export const te: DeepPartial<Dict> = {
  nav: {
    today: "ఈరోజు", farm: "నా పొలం", farmShort: "పొలం", maps: "మ్యాప్‌లు", markets: "మార్కెట్లు", money: "డబ్బు",
    inputs: "సాగు సామగ్రి", ask: "KAIROSని అడగండి", more: "మరిన్ని", overview: "అవలోకనం", features: "ఫీచర్లు", about: "గురించి",
    openDemo: "డెమో తెరవండి", search: "వెతకండి", searchPlaceholder: "ఫీచర్లు, పొలాలు, మార్కెట్లు వెతకండి…",
    searchNoResults: "సరిపోలే ఫీచర్ లేదు. “ధర”, “ఖర్చు” లేదా “పథకం” ప్రయత్నించండి.", searchHint: "షార్ట్‌కట్: Ctrl K",
    notifications: "నోటిఫికేషన్లు", profile: "ప్రొఫైల్", profileName: "డెమో రైతు", menuQuick: "త్వరిత గమ్యాలు",
    menuFeatures: "మరిన్ని ఫీచర్లు", menuAccount: "ఖాతా & సహాయం", allFeatures: "అన్ని ఫీచర్లు", backToOverview: "అవలోకనానికి తిరిగి",
    switchFarm: "పొలం లేదా సీజన్ మార్చండి", currentFarm: "ప్రస్తుత పొలం", currentSeason: "సీజన్",
  },
  locales: { en: "English", te: "తెలుగు", hi: "हिन्दी" },
};
