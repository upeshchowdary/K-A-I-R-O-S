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
  voice: {
    text: "టైప్", call: "కాల్", textLabel: "KAIROSకి టైప్ చేయండి", callLabel: "KAIROSకి కాల్ చేసి మాట్లాడండి", region: "KAIROSతో వాయిస్ కాల్",
    connecting: "కలుపుతున్నా…", listening: "వింటున్నా", hearing: "మీ మాట వింటున్నా…", thinking: "చూస్తున్నా…", speaking: "చెబుతున్నా", muted: "మ్యూట్",
    mute: "మ్యూట్", unmute: "అన్‌మ్యూట్", end: "కాల్ ముగించు", language: "కాల్ భాష", you: "మీరు", kairos: "KAIROS",
    hint: "మామూలుగా మాట్లాడండి. చెప్పడం అయ్యాక ఆగండి, మధ్యలో ఆపాలంటే మాట్లాడేయండి.", safety: "రికార్డు మార్చే ఏ పనికైనా మీరు ఒకసారి నొక్కాలి.",
    privacy: "మీ మాట ఈ పరికరంలోనే అక్షరాలుగా మారుతుంది. ఆ అక్షరాలు మాత్రమే అసిస్టెంట్‌కి వెళ్తాయి.",
    unavailable: "ఈ పరికరంలో వాయిస్ ఇప్పుడు పనిచేయట్లేదు. టైప్ చేయొచ్చు.", micBlocked: "ఈ సైట్‌కి మైక్ అనుమతి ఆఫ్‌లో ఉంది. అడ్రస్ బార్‌లో అనుమతించి మళ్ళీ కాల్ చేయండి.",
    micSilent: "మీ మైక్ నుండి శబ్దం రావట్లేదు. Windows సౌండ్ సెట్టింగ్స్‌లో మైక్ మ్యూట్ అయ్యిందేమో లేదా వాల్యూమ్ 0% ఉందేమో చూడండి.",
    failed: "ఏదో తేడా వచ్చింది. ఇంకోసారి చెప్పండి లేదా టైప్ చేయండి.", close: "మూసివేయి",
  },
  locales: { en: "English", te: "తెలుగు", hi: "हिन्दी" },
};
