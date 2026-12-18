"use client";
/**
 * Public story copy (overview, features, about). Narrative only — every number shown on the story
 * pages comes from lib/data. Telugu/Hindi are draft translations pending native-speaker review.
 */
import { useI18n } from "./index";

const en = {
  chapters: ["First light", "The decision gap", "See the living farm", "Decide before acting", "Spend wisely, together", "Knowledge within reach", "Insights into actions", "Every rupee visible", "The next season"],
  rail: "Story chapters",
  jump: "Jump to chapter",
  c1: {
    eyebrow: "Andhra Pradesh paddy · illustrative demo",
    title: "Every season. Every decision. A better-informed harvest.",
    sub: "KAIROS brings field observations, market information and farm economics together to help you make informed decisions.",
    explore: "Explore features",
    skip: "Skip the story",
    note: "Landscape rendered from a synthetic 3D world — not a real farm. The demo uses local sample data only.",
    scroll: "Scroll to begin",
  },
  c2: {
    title: "Every week brings a decision — and uncertainty.",
    items: [
      ["Weather moves the plan", "Rain, heat and dry spells change the right day to drain, spray or harvest."],
      ["Prices move after you decide", "Mandi prices shift between harvest and sale. A modal price is not a promise."],
      ["Costs add up quietly", "Inputs, labour, transport and interest decide what you actually keep."],
    ],
    link: "See how KAIROS helps",
  },
  c3: {
    eyebrow: "My farm · Maps",
    title: "See the living farm.",
    body: "Field boundaries, crop stage, satellite indicators, weather and soil — each with its source, date and quality.",
    caveat: "A vegetation proxy is not a diagnosis.",
    layers: ["Boundaries", "Crop stage", "Vegetation proxy"],
    layerLabel: "Map layer",
    caption: "The same fields you saw from the ground — traced on the illustrative aerial view.",
    openMaps: "Open Maps Explorer",
    openFarm: "Open my farm",
    noValue: "no usable value",
  },
  c4: {
    eyebrow: "Compare plans · Markets · Supply outlook",
    title: "Decide before you act.",
    body: "Compare harvest and sale options after transport, drying, fees and losses — with ranges, not single promises.",
    option: "Option",
    net: "Net proceeds after costs",
    gross: "Gross before costs",
    forecast: "Forecast range, next 7 days",
    perQ: "per quintal",
    lesson: "The higher price is not always the better deal.",
    best: "Best net (feasible)",
    blocked: "Blocked",
    compare: "Compare plans",
    markets: "Explore markets",
    sampleNote: "Sample data · ranges are not offers",
  },
  c5: {
    eyebrow: "Check purchase · Group buying",
    title: "Spend wisely, together.",
    body: "Check a product and price before you buy. Join nearby farmers to buy together — your own share stays private.",
    perKg: "Delivered price per kg",
    smaller: "Smaller pack",
    larger: "Larger pack + delivery",
    point: "A bigger pack is not automatically cheaper once delivery is added.",
    inspect: "Inspect sample receipt",
    groups: "Explore group buying",
    groupLabel: "Nearby demand combines into one order; each farmer sees only their own share.",
  },
  c6: {
    eyebrow: "Ask KAIROS · Knowledge · Schemes",
    title: "Knowledge within reach.",
    body: "Ask in Telugu, Hindi or English. Important values are confirmed before use, evidence is shown with its limits, and schemes are checked rule by rule.",
    sample: "Sample question",
    q: { en: "What did I earn from paddy this season?", te: "ఈ సీజన్‌లో వరి నుండి నాకు ఎంత వచ్చింది?", hi: "इस मौसम में धान से मुझे कितना मिला?" },
    confirm: "Confirm before use",
    notLive: "Sample conversation — not a live assistant.",
    schemeTitle: "Scheme check (synthetic rule)",
    facts: [["Land record", "known"], ["Crop insurance enrolment", "missing"], ["Result", "unknown until the missing fact is added"]],
    ask: "Try Ask KAIROS",
    schemes: "Explore schemes",
    knowledge: "Browse knowledge",
  },
  c7: {
    eyebrow: "Actions",
    title: "Turn insights into actions — only with your approval.",
    body: "Every action shows exact terms before anything happens. Status and receipts are tracked until they match.",
    steps: [["Preview", "Exact product, quantity, price, fees and recipient."], ["Review", "Warnings and evidence, side by side."], ["Simulated approval", "Saved locally — nothing is sent."], ["Reconcile", "Receipts matched; partial deliveries stay visible."]],
    next: "Next step",
    reset: "Start again",
    cta: "See the approval demo",
    note: "No real orders, payments or messages are sent from this demo.",
  },
  c8: {
    eyebrow: "Money",
    title: "Make every rupee visible.",
    body: "Actual income and costs, verified savings and modelled estimates — kept apart, never mixed.",
    chart: "Net margin, actual (sample season)",
    estimate: "Estimated benefit — modelled, not measured",
    cta: "Explore money",
  },
  c9: {
    title: "Make the next decision with confidence.",
    index: "Everything in KAIROS",
    maps: "Maps Explorer",
    scopeTitle: "What this demo is",
    scope: "A frontend prototype with illustrative, locally stored data. It makes no profit, price, yield or eligibility guarantees and sends nothing anywhere.",
    privacy: "Privacy: preferences and drafts stay in this browser.",
    top: "Back to top",
  },
  features: {
    title: "Eleven capabilities, one season.",
    intro: "Grouped by what you need to do: observe, decide, act and verify. Every link opens the working demo.",
    open: "Open",
    back: "Back to the story",
  },
  about: {
    title: "About KAIROS",
    intro: "KAIROS means acting at the right moment. This demo shows how field, market and money information could come together for an Indian farmer — honestly labelled, with limits stated.",
    loopTitle: "The decision loop",
    loop: ["Observe", "Validate", "Predict", "Compare", "Recommend", "Approve", "Execute", "Reconcile", "Verify", "Learn"],
    limitsTitle: "Evidence and limits",
    limits: [
      "Satellite indicators are coarse proxies, not crop diagnoses or soil and groundwater measurements.",
      "Forecasts are ranges, never offers. Modal mandi prices are not guaranteed sale prices.",
      "Savings count as verified only against a truly comparable real quote; estimates stay labelled.",
      "Scheme checks follow encoded rules and never replace an official decision.",
    ],
    scopeTitle: "Demo scope",
    scope: [
      "Frontend only: no backend, accounts, payments or external services.",
      "All farms, fields, prices and documents are synthetic and illustrative.",
      "Translations are drafts pending native-speaker review.",
      "Usability with farmers has not yet been tested.",
    ],
    privacyTitle: "Privacy",
    privacy: "The demo stores only preferences and drafts in your browser. You can reset everything from Settings.",
    cta: "Explore the demo",
    features: "See all features",
  },
  footer: { story: "Story", demo: "Demo", rights: "Illustrative prototype · AVIO FarmMargin AI" },
};

type Widen<T> = T extends string ? string : { [K in keyof T]: Widen<T[K]> };
export type StoryText = Widen<typeof en>;

const te: StoryText = {
  ...en,
  chapters: ["తొలి వెలుగు", "నిర్ణయాల అంతరం", "జీవమున్న పొలాన్ని చూడండి", "చేసే ముందు నిర్ణయించండి", "తెలివిగా, కలిసి ఖర్చు", "చేతికందే జ్ఞానం", "ఆలోచన నుండి చర్యకు", "ప్రతి రూపాయి కనిపించేలా", "తదుపరి సీజన్"],
  rail: "కథ అధ్యాయాలు", jump: "అధ్యాయానికి వెళ్ళండి",
  c1: { eyebrow: "ఆంధ్రప్రదేశ్ వరి · ఉదాహరణ డెమో", title: "ప్రతి సీజన్. ప్రతి నిర్ణయం. మరింత అవగాహనతో పంట.", sub: "పొలం పరిశీలనలు, మార్కెట్ సమాచారం, వ్యవసాయ ఆర్థికాలను KAIROS ఒకచోట చేర్చి, మీరు సమాచారంతో నిర్ణయాలు తీసుకునేలా సహాయపడుతుంది.", explore: "ఫీచర్లు చూడండి", skip: "కథను దాటవేయండి", note: "కృత్రిమ 3D ప్రపంచం నుండి రూపొందించిన దృశ్యం — నిజమైన పొలం కాదు. డెమో స్థానిక నమూనా డేటాను మాత్రమే వాడుతుంది.", scroll: "ప్రారంభించడానికి స్క్రోల్ చేయండి" },
  c2: { title: "ప్రతి వారం ఒక నిర్ణయం — అనిశ్చితితో.", items: [["వాతావరణం ప్రణాళికను మారుస్తుంది", "వర్షం, ఎండ, పొడి రోజులు నీరు తీయడం, పిచికారీ, కోతకు సరైన రోజును మారుస్తాయి."], ["నిర్ణయం తర్వాత ధరలు మారుతాయి", "కోత నుండి అమ్మకం మధ్య మండీ ధరలు మారుతాయి. మోడల్ ధర హామీ కాదు."], ["ఖర్చులు నిశ్శబ్దంగా పెరుగుతాయి", "ఇన్‌పుట్‌లు, కూలీ, రవాణా, వడ్డీ — మీ చేతికి ఎంత మిగులుతుందో నిర్ణయిస్తాయి."]], link: "KAIROS ఎలా సహాయపడుతుందో చూడండి" },
  c3: { ...en.c3, eyebrow: "నా పొలం · మ్యాప్‌లు", title: "జీవమున్న పొలాన్ని చూడండి.", body: "పొలం సరిహద్దులు, పంట దశ, ఉపగ్రహ సూచికలు, వాతావరణం, నేల — ప్రతిదానికి మూలం, తేదీ, నాణ్యతతో.", caveat: "వృక్ష సూచిక రోగ నిర్ధారణ కాదు.", layers: ["సరిహద్దులు", "పంట దశ", "వృక్ష సూచిక"], layerLabel: "మ్యాప్ పొర", caption: "నేల నుండి చూసిన అదే పొలాలు — ఉదాహరణ పై దృశ్యంపై గీసినవి.", openMaps: "మ్యాప్‌లు తెరవండి", openFarm: "నా పొలం తెరవండి", noValue: "విలువ అందుబాటులో లేదు" },
  c4: { ...en.c4, title: "చేసే ముందు నిర్ణయించండి.", body: "రవాణా, ఆరబెట్టడం, రుసుములు, నష్టాల తర్వాత కోత, అమ్మకం ఎంపికలను పోల్చండి — ఒకే హామీ కాదు, పరిధులతో.", option: "ఎంపిక", net: "ఖర్చుల తర్వాత నికర రాబడి", gross: "ఖర్చులకు ముందు మొత్తం", forecast: "అంచనా పరిధి, తదుపరి 7 రోజులు", perQ: "క్వింటాల్‌కు", lesson: "ఎక్కువ ధర ఎప్పుడూ మంచి ఒప్పందం కాదు.", best: "ఉత్తమ నికర (సాధ్యం)", blocked: "నిరోధించబడింది", compare: "ప్రణాళికలు పోల్చండి", markets: "మార్కెట్లు చూడండి", sampleNote: "నమూనా డేటా · పరిధులు ఆఫర్లు కావు" },
  c5: { ...en.c5, title: "తెలివిగా, కలిసి ఖర్చు చేయండి.", body: "కొనే ముందు ఉత్పత్తి, ధరను తనిఖీ చేయండి. సమీప రైతులతో కలిసి కొనండి — మీ వాటా గోప్యంగా ఉంటుంది.", perKg: "కిలోకు డెలివరీ ధర", smaller: "చిన్న ప్యాక్", larger: "పెద్ద ప్యాక్ + డెలివరీ", point: "డెలివరీ కలిపితే పెద్ద ప్యాక్ ఎప్పుడూ చవక కాదు.", inspect: "నమూనా రసీదు చూడండి", groups: "సమూహ కొనుగోలు చూడండి", groupLabel: "సమీప డిమాండ్ ఒకే ఆర్డర్‌గా కలుస్తుంది; ప్రతి రైతు తన వాటా మాత్రమే చూస్తారు." },
  c6: { ...en.c6, title: "చేతికందే జ్ఞానం.", body: "తెలుగు, హిందీ లేదా ఇంగ్లీషులో అడగండి. ముఖ్యమైన విలువలు వాడే ముందు నిర్ధారిస్తారు, ఆధారాలు పరిమితులతో చూపిస్తారు, పథకాలను నియమం వారీగా తనిఖీ చేస్తారు.", sample: "నమూనా ప్రశ్న", confirm: "వాడే ముందు నిర్ధారించండి", notLive: "నమూనా సంభాషణ — ప్రత్యక్ష సహాయకుడు కాదు.", schemeTitle: "పథకం తనిఖీ (కృత్రిమ నియమం)", facts: [["భూమి రికార్డు", "తెలుసు"], ["పంట బీమా నమోదు", "లేదు"], ["ఫలితం", "లేని సమాచారం చేర్చే వరకు తెలియదు"]], ask: "KAIROSని అడగండి", schemes: "పథకాలు చూడండి", knowledge: "జ్ఞానం చూడండి" },
  c7: { ...en.c7, title: "ఆలోచనలను చర్యలుగా — మీ ఆమోదంతో మాత్రమే.", body: "ఏదైనా జరిగే ముందు ప్రతి చర్య ఖచ్చితమైన షరతులను చూపిస్తుంది. రసీదులు సరిపోలే వరకు స్థితిని ట్రాక్ చేస్తారు.", steps: [["ముందుచూపు", "ఖచ్చితమైన ఉత్పత్తి, పరిమాణం, ధర, రుసుములు, గ్రహీత."], ["సమీక్ష", "హెచ్చరికలు, ఆధారాలు పక్కపక్కనే."], ["నమూనా ఆమోదం", "స్థానికంగా సేవ్ — ఏమీ పంపబడదు."], ["సరిపోల్చడం", "రసీదులు సరిపోలుస్తారు; పాక్షిక డెలివరీలు కనిపిస్తాయి."]], next: "తదుపరి దశ", reset: "మళ్ళీ ప్రారంభించండి", cta: "ఆమోద డెమో చూడండి", note: "ఈ డెమో నుండి నిజమైన ఆర్డర్లు, చెల్లింపులు, సందేశాలు పంపబడవు." },
  c8: { ...en.c8, eyebrow: "డబ్బు", title: "ప్రతి రూపాయి కనిపించేలా.", body: "వాస్తవ ఆదాయం, ఖర్చులు, ధృవీకరించిన పొదుపు, నమూనా అంచనాలు — వేర్వేరుగా, ఎప్పుడూ కలపకుండా.", chart: "నికర మార్జిన్, వాస్తవం (నమూనా సీజన్)", estimate: "అంచనా లాభం — నమూనా, కొలవలేదు", cta: "డబ్బు చూడండి" },
  c9: { title: "తదుపరి నిర్ణయాన్ని నమ్మకంతో తీసుకోండి.", index: "KAIROSలో అన్నీ", maps: "మ్యాప్‌ల ఎక్స్‌ప్లోరర్", scopeTitle: "ఈ డెమో ఏమిటి", scope: "ఉదాహరణ, స్థానికంగా నిల్వ చేసిన డేటాతో ఫ్రంట్‌ఎండ్ నమూనా. లాభం, ధర, దిగుబడి లేదా అర్హత హామీలు ఇవ్వదు, ఏమీ ఎక్కడికీ పంపదు.", privacy: "గోప్యత: ప్రాధాన్యతలు, ముసాయిదాలు ఈ బ్రౌజర్‌లోనే ఉంటాయి.", top: "పైకి వెళ్ళండి" },
  features: { title: "పదకొండు సామర్థ్యాలు, ఒక సీజన్.", intro: "మీరు చేయవలసిన దాని ప్రకారం: గమనించండి, నిర్ణయించండి, చర్య తీసుకోండి, ధృవీకరించండి. ప్రతి లింక్ పనిచేసే డెమోను తెరుస్తుంది.", open: "తెరవండి", back: "కథకు తిరిగి" },
  about: { ...en.about, title: "KAIROS గురించి", intro: "KAIROS అంటే సరైన సమయంలో చర్య. పొలం, మార్కెట్, డబ్బు సమాచారం భారతీయ రైతుకు ఎలా కలిసి రావచ్చో ఈ డెమో చూపిస్తుంది — నిజాయితీగా, పరిమితులతో.", loopTitle: "నిర్ణయ చక్రం", limitsTitle: "ఆధారాలు, పరిమితులు", scopeTitle: "డెమో పరిధి", privacyTitle: "గోప్యత", cta: "డెమో చూడండి", features: "అన్ని ఫీచర్లు చూడండి" },
  footer: { story: "కథ", demo: "డెమో", rights: "ఉదాహరణ నమూనా · AVIO FarmMargin AI" },
};

const hi: StoryText = {
  ...en,
  chapters: ["पहली रोशनी", "निर्णयों का अंतर", "जीवित खेत देखें", "करने से पहले तय करें", "समझदारी से, साथ मिलकर खर्च", "पहुँच में ज्ञान", "सोच से कार्रवाई तक", "हर रुपया दिखे", "अगला मौसम"],
  rail: "कहानी के अध्याय", jump: "अध्याय पर जाएँ",
  c1: { eyebrow: "आंध्र प्रदेश धान · उदाहरण डेमो", title: "हर मौसम। हर निर्णय। बेहतर जानकारी वाली फ़सल।", sub: "KAIROS खेत के अवलोकन, बाज़ार की जानकारी और खेती का अर्थशास्त्र एक साथ लाता है, ताकि आप जानकारी के साथ निर्णय ले सकें।", explore: "सुविधाएँ देखें", skip: "कहानी छोड़ें", note: "कृत्रिम 3D दुनिया से बना दृश्य — वास्तविक खेत नहीं। डेमो केवल स्थानीय नमूना डेटा उपयोग करता है।", scroll: "शुरू करने के लिए स्क्रॉल करें" },
  c2: { title: "हर हफ़्ते एक निर्णय — और अनिश्चितता।", items: [["मौसम योजना बदलता है", "बारिश, गर्मी और सूखे दिन पानी निकालने, छिड़काव या कटाई का सही दिन बदल देते हैं।"], ["निर्णय के बाद कीमतें बदलती हैं", "कटाई और बिक्री के बीच मंडी भाव बदलते हैं। मोडल भाव वादा नहीं है।"], ["खर्च चुपचाप बढ़ते हैं", "इनपुट, मज़दूरी, परिवहन और ब्याज तय करते हैं कि आपके पास कितना बचेगा।"]], link: "देखें KAIROS कैसे मदद करता है" },
  c3: { ...en.c3, eyebrow: "मेरा खेत · नक्शे", title: "जीवित खेत देखें।", body: "खेत की सीमाएँ, फसल अवस्था, उपग्रह संकेतक, मौसम और मिट्टी — हर एक का स्रोत, तारीख़ और गुणवत्ता के साथ।", caveat: "वनस्पति संकेतक निदान नहीं है।", layers: ["सीमाएँ", "फसल अवस्था", "वनस्पति संकेतक"], layerLabel: "नक्शा परत", caption: "वही खेत जो आपने ज़मीन से देखे — उदाहरण हवाई दृश्य पर रेखांकित।", openMaps: "नक्शे खोलें", openFarm: "मेरा खेत खोलें", noValue: "मान उपलब्ध नहीं" },
  c4: { ...en.c4, title: "करने से पहले तय करें।", body: "परिवहन, सुखाई, शुल्क और नुकसान के बाद कटाई और बिक्री के विकल्प तुलना करें — एक वादा नहीं, सीमाओं के साथ।", option: "विकल्प", net: "खर्च के बाद शुद्ध आय", gross: "खर्च से पहले कुल", forecast: "पूर्वानुमान सीमा, अगले 7 दिन", perQ: "प्रति क्विंटल", lesson: "ऊँची कीमत हमेशा बेहतर सौदा नहीं होती।", best: "सबसे अच्छा शुद्ध (संभव)", blocked: "रोका गया", compare: "योजनाएँ तुलना करें", markets: "बाज़ार देखें", sampleNote: "नमूना डेटा · सीमाएँ ऑफ़र नहीं" },
  c5: { ...en.c5, title: "समझदारी से, साथ मिलकर खर्च करें।", body: "खरीदने से पहले उत्पाद और कीमत जाँचें। पास के किसानों के साथ मिलकर खरीदें — आपका हिस्सा निजी रहता है।", perKg: "प्रति किग्रा डिलीवरी कीमत", smaller: "छोटा पैक", larger: "बड़ा पैक + डिलीवरी", point: "डिलीवरी जोड़ने पर बड़ा पैक अपने-आप सस्ता नहीं होता।", inspect: "नमूना रसीद देखें", groups: "समूह खरीद देखें", groupLabel: "पास की माँग एक ऑर्डर में मिलती है; हर किसान केवल अपना हिस्सा देखता है।" },
  c6: { ...en.c6, title: "पहुँच में ज्ञान।", body: "तेलुगु, हिंदी या अंग्रेज़ी में पूछें। ज़रूरी मान उपयोग से पहले पुष्टि होते हैं, प्रमाण सीमाओं के साथ दिखते हैं, और योजनाएँ नियम-दर-नियम जाँची जाती हैं।", sample: "नमूना प्रश्न", confirm: "उपयोग से पहले पुष्टि करें", notLive: "नमूना बातचीत — लाइव सहायक नहीं।", schemeTitle: "योजना जाँच (कृत्रिम नियम)", facts: [["भूमि रिकॉर्ड", "ज्ञात"], ["फसल बीमा नामांकन", "अनुपलब्ध"], ["परिणाम", "जानकारी जोड़ने तक अज्ञात"]], ask: "KAIROS से पूछें", schemes: "योजनाएँ देखें", knowledge: "ज्ञान देखें" },
  c7: { ...en.c7, title: "सोच को कार्रवाई में बदलें — केवल आपकी मंज़ूरी से।", body: "कुछ भी होने से पहले हर कार्रवाई सटीक शर्तें दिखाती है। रसीदें मिलने तक स्थिति ट्रैक होती है।", steps: [["पूर्वावलोकन", "सटीक उत्पाद, मात्रा, कीमत, शुल्क और प्राप्तकर्ता।"], ["समीक्षा", "चेतावनियाँ और प्रमाण, साथ-साथ।"], ["नमूना मंज़ूरी", "स्थानीय रूप से सहेजी — कुछ नहीं भेजा जाता।"], ["मिलान", "रसीदें मिलाई जाती हैं; आंशिक डिलीवरी दिखती रहती है।"]], next: "अगला चरण", reset: "फिर से शुरू करें", cta: "मंज़ूरी डेमो देखें", note: "इस डेमो से कोई वास्तविक ऑर्डर, भुगतान या संदेश नहीं भेजा जाता।" },
  c8: { ...en.c8, eyebrow: "पैसा", title: "हर रुपया दिखे।", body: "वास्तविक आय और खर्च, सत्यापित बचत और मॉडल अनुमान — अलग-अलग, कभी मिलाए नहीं।", chart: "शुद्ध मार्जिन, वास्तविक (नमूना मौसम)", estimate: "अनुमानित लाभ — मॉडल, मापा नहीं", cta: "पैसा देखें" },
  c9: { title: "अगला निर्णय भरोसे के साथ लें।", index: "KAIROS में सब कुछ", maps: "नक्शा एक्सप्लोरर", scopeTitle: "यह डेमो क्या है", scope: "उदाहरण, स्थानीय रूप से संग्रहीत डेटा वाला फ्रंटएंड प्रोटोटाइप। यह लाभ, कीमत, उपज या पात्रता की गारंटी नहीं देता और कुछ भी कहीं नहीं भेजता।", privacy: "निजता: पसंद और मसौदे इसी ब्राउज़र में रहते हैं।", top: "ऊपर जाएँ" },
  features: { title: "ग्यारह क्षमताएँ, एक मौसम।", intro: "आपके काम के अनुसार: देखें, तय करें, करें और सत्यापित करें। हर लिंक चालू डेमो खोलता है।", open: "खोलें", back: "कहानी पर वापस" },
  about: { ...en.about, title: "KAIROS के बारे में", intro: "KAIROS का अर्थ है सही समय पर कार्रवाई। यह डेमो दिखाता है कि खेत, बाज़ार और पैसे की जानकारी भारतीय किसान के लिए कैसे एक साथ आ सकती है — ईमानदारी से, सीमाओं के साथ।", loopTitle: "निर्णय चक्र", limitsTitle: "प्रमाण और सीमाएँ", scopeTitle: "डेमो का दायरा", privacyTitle: "निजता", cta: "डेमो देखें", features: "सभी सुविधाएँ देखें" },
  footer: { story: "कहानी", demo: "डेमो", rights: "उदाहरण प्रोटोटाइप · AVIO FarmMargin AI" },
};

const STORY: Record<"en" | "te" | "hi", StoryText> = { en, te, hi };

export function useStoryText(): StoryText {
  const { locale } = useI18n();
  return STORY[locale];
}
