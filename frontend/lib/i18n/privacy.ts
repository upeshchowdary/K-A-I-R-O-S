/** What the site really keeps and passes on. Each line says what the code does: change the line when the code changes (docs/frontend/ACCOUNTS.md). */
export const privacy = {
  title: "What KAIROS keeps, and who sees it.",
  lead: "You write down your farm; KAIROS keeps it for you. It shows no advertisements, sells nothing about you and uses nothing that follows visitors from site to site.",
  asOf: "As the site works on {day}.", day: "2026-12-29",
  parts: [
    { id: "keeps", h: "What is kept", rows: [
      ["Your account", "Your username, your email and your password. The password is kept only in a scrambled form that nobody can read back."],
      ["If you use Google", "Google tells KAIROS your name, your email, whether the email is proved, and a number that stands for your Google account. They are used to let you in and for nothing else. The keys Google gives for this are stored encrypted. The address of your Google photo is not kept, and KAIROS cannot read your mail, files or contacts."],
      ["What you write", "Your fields with their corners on the map, the money book, stock, bills and labels with their photos, notes, jobs, your answers for schemes, your chat with the assistant and what it remembers."],
      ["Signing in", "For each sign-in, the time, the network address and the kind of browser. It ends 30 days after your last visit. Network addresses are also used to count tries, so that nobody can guess passwords all day."],
    ] },
    { id: "where", h: "Where it is", rows: [
      ["In a database", "The site runs at Vercel and the database is at Neon. The site gives your things only to your own sign-in, so no other visitor can open them. The person who runs KAIROS holds the key to the database."],
      ["In your browser", "A copy, so that the pages work without a signal. Signing out takes it away. Only what could not be saved yet waits there for your return."],
      ["In the demo", "Without an account nothing you write is saved on the server. It stays in that browser until you clear it, and anybody who uses the same browser can see it."],
      ["Cookies", "One that keeps you signed in, or one that says you opened the demo. While you sign in with Google, two short ones more. None is for advertising."],
    ] },
    { id: "others", h: "What other services get", note: "Only when you use the part that needs them. They do not get your name, email or password from KAIROS, but they work by their own rules, and may keep what they receive.", rows: [
      ["You ask the assistant", "Your question, the last part of the chat, what the assistant remembers and the parts of your farm the answer needs go to Groq. When you ask about ground water or the air, the district goes to India-WRIS and the place to OpenAQ and Open-Meteo. For your tax, job, pension and caste answers it learns only that you answered."],
      ["You make a call", "Each sentence you say goes to Sarvam or Groq to be turned into words, and the words of the reply go to Sarvam to be spoken. KAIROS keeps no recording."],
      ["You give Eye a photo", "The photo goes to Google's Gemini, and for a second look to Gemini again, OpenRouter or Groq. Do not photograph people or papers with numbers."],
      ["You open the map or the picture of a field", "Your browser fetches the pictures straight from Esri, OpenFreeMap, Mapterhorn and Amazon. They see your network address and which part of the map you look at. Crop pictures come through KAIROS from Google Earth Engine, which sees the place but not your address."],
      ["You press 3D on the map", "Your browser fetches the 3D ground straight from Google, which sees your network address and which part of the land you look at. KAIROS opens it through Cesium, which learns only that somebody opened it."],
      ["You mark a field", "Its corners go to Google Earth Engine, or to Copernicus, to read how green the crop is. Its middle goes to OpenStreetMap for the name of the village and to SoilGrids and Open-Meteo for the soil."],
      ["You look for a place", "The words you type and the middle of your map go to Photon, or to OpenStreetMap."],
      ["You see the weather", "The place, to about a kilometre, goes to Open-Meteo. When the site itself gets no answer, your browser asks Open-Meteo directly, and it sees your network address."],
      ["You forget your password", "The code travels to you through a mail service, which sees your email address."],
    ] },
    { id: "delete", h: "How to take it back", rows: [
      ["See it and take it with you", "Open More, then My data. It shows how much is kept, and Download my data puts it into one file. Photos are counted in the file but not included."],
      ["Delete what you wrote", "Delete everything, on the same page, removes it from your account and your browser. The account stays."],
      ["Delete the account", "Delete my account, on the same page, removes the account, every sign-in, everything you wrote and the photos from the database at once. Sign out on your other devices first: a copy in their browsers is out of reach. The database service can hold older copies for a while for repairs."],
      ["What was already sent", "KAIROS cannot call back a question or a photo from another service. Its own rules say how long it is kept:"],
    ] },
  ] as { id: string; h: string; note?: string; rows: [string, string][] }[],
  rules: [["Google", "https://policies.google.com/privacy"], ["Groq", "https://groq.com/privacy-policy/"], ["Sarvam", "https://www.sarvam.ai/privacy-policy"], ["OpenRouter", "https://openrouter.ai/privacy"], ["Vercel", "https://vercel.com/legal/privacy-policy"], ["Neon", "https://neon.com/privacy-policy"], ["Esri", "https://www.esri.com/en-us/privacy/overview"], ["Open-Meteo", "https://open-meteo.com/en/terms"], ["OpenStreetMap", "https://osmfoundation.org/wiki/Privacy_Policy"]] as [string, string][],
  open: "Open My data", never: "KAIROS never asks for your Aadhaar or bank numbers, and never asks for a code by phone.",
};
