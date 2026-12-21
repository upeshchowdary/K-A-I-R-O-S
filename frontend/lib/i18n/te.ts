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
    region: "KAIROSతో మాట్లాడండి", start: "మాట్లాడండి", stop: "అయిపోయింది", listening: "వింటున్నా…", transcribing: "అర్థం చేసుకుంటున్నా…",
    thinking: "చూస్తున్నా…", language: "మాట్లాడే భాష", auto: "ఆటో", handsFree: "చేతులు లేకుండా",
    handsFreeHint: "మీరు ఆగగానే ఆగి, స్పష్టమైన అడుగులను వెంటనే చేస్తుంది. రికార్డు మార్చే ఏ పనికైనా మీరు ఒకసారి నొక్కాలి.",
    readReplies: "జవాబు వినిపించు", stopReply: "ఆపు", review: "నేను విన్నది సరిచూడండి", uncertain: "సరిగ్గా విన్నానో లేదో — పేర్లు, తేదీలు, అంకెలు ఒకసారి చూడండి.",
    run: "చేయి", discard: "వద్దు", unavailable: "ఈ పరికరంలో వాయిస్ ఇప్పుడు పనిచేయట్లేదు. టైప్ చేయొచ్చు.",
    empty: "ఏమీ వినిపించలేదు. మైక్‌కి కొంచెం దగ్గరగా మళ్ళీ చెప్పండి.", micBlocked: "ఈ సైట్‌కి మైక్ అనుమతి ఆఫ్‌లో ఉంది.",
    examples: "ఇలా అడగండి: “గుంటూరులో మొక్కజొన్న రేటు ఎంత?” · “వాతావరణం చూపించు” · “కాకినాడ టమాటా ధర”",
    privacy: "మీ మాట ఈ పరికరంలోనే అక్షరాలుగా మారుతుంది. మీరు పంపే అక్షరాలు మాత్రమే అసిస్టెంట్‌కి వెళ్తాయి.",
    engine: "గుర్తించింది", failed: "ఏదో తేడా వచ్చింది. ఇంకోసారి చెప్పండి లేదా టైప్ చేయండి.",
    micSilent: "మీ మైక్ నుండి శబ్దం రావట్లేదు. Windows సౌండ్ సెట్టింగ్స్‌లో మైక్ మ్యూట్ అయ్యిందేమో లేదా వాల్యూమ్ 0% ఉందేమో చూడండి.",
  },
  locales: { en: "English", te: "తెలుగు", hi: "हिन्दी" },
};
