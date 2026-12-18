import type { DeepPartial } from "./types";
import type { Dict } from "./en";
/** Hindi overrides (draft translation — native-speaker review pending). Missing keys fall back to English. */
export const hi: DeepPartial<Dict> = {
  nav: {
    today: "आज", farm: "मेरा खेत", farmShort: "खेत", maps: "नक्शे", markets: "बाज़ार", money: "पैसा",
    inputs: "कृषि सामग्री", ask: "KAIROS से पूछें", more: "और", overview: "परिचय", features: "सुविधाएँ", about: "जानकारी",
    openDemo: "डेमो खोलें", search: "खोजें", searchPlaceholder: "सुविधाएँ, खेत, बाज़ार खोजें…",
    searchNoResults: "कोई मिलती सुविधा नहीं। “कीमत”, “खर्च” या “योजना” आज़माएँ।", searchHint: "शॉर्टकट: Ctrl K",
    notifications: "सूचनाएँ", profile: "प्रोफ़ाइल", profileName: "डेमो किसान", menuQuick: "त्वरित गंतव्य",
    menuFeatures: "और सुविधाएँ", menuAccount: "खाता और सहायता", allFeatures: "सभी सुविधाएँ", backToOverview: "परिचय पर वापस",
    switchFarm: "खेत या मौसम बदलें", currentFarm: "वर्तमान खेत", currentSeason: "मौसम",
  },
  locales: { en: "English", te: "తెలుగు", hi: "हिन्दी" },
};
