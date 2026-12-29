/** What KAIROS says out loud on a call, in the call's language (not the screen's). */
export const callLines = {
  te: {
    hello: "చెప్పండి, ఏం కావాలి?",
    notCaught: "సరిగా వినపడలేదండి, ఇంకోసారి చెప్తారా?",
    unclear: "సరిగ్గా అర్థం కాలేదండి, ఏమీ చేయలేదు. ఇంకోసారి కొంచెం నెమ్మదిగా చెప్తారా?",
    dropped: "సరే, అది ఆపేశా.",
    nothingYet: "ఇంకా ఏమీ చెప్పలేదండి. ఏం కావాలో అడగండి.",
    failed: "ఏదో తేడా వచ్చిందండి. ఇంకోసారి చెప్పండి.",
    bye: "సరే అండి, ఉంటాను.",
  },
  en: {
    hello: "Hi! What do you need?",
    notCaught: "Sorry, I didn't catch that. Say it again?",
    unclear: "I didn't catch that clearly, so I haven't done anything. Could you say it again?",
    dropped: "Okay, stopped that.",
    nothingYet: "I haven't said anything yet. What do you need?",
    failed: "Something went wrong there. Say it once more?",
    bye: "Okay, bye for now.",
  },
} as const;
/** Said while a longer answer is being worked out. */
export const fillerLine = (lang: "te" | "en" | "hi") => lang === "te" ? "ఒక్క నిమిషం అండి, చూస్తున్నా." : "Give me a sec, checking.";
