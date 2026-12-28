/** The words of signing in, on the page and in the letters. */
export const account = {
  title: { in: "Sign in · KAIROS", up: "Create an account · KAIROS", forgot: "New password · KAIROS" },
  home: "KAIROS, home",
  or: "or use your email",
  google: "Continue with Google",
  demo: { go: "Try the demo", busy: "Opening the demo", note: "No email needed. You will see a sample farm." },
  email: "Email", emailHint: "name@example.com", name: "Username", password: "Password", newPassword: "New password",
  show: "Show", hide: "Hide", showIt: "Show password", hideIt: "Hide password",
  meant: "Did you mean {x}?",
  in: { h: "Sign in", note: "Good to see you again.", go: "Sign in", busy: "Signing in", forgot: "Forgot password?", other: "New here?", otherGo: "Create an account" },
  up: { h: "Create an account", note: "Free. A username, an email and a password are enough.", go: "Create account", busy: "Creating your account", other: "Already have an account?", otherGo: "Sign in", rule: "At least 8 characters. Three or four words you will remember work well." },
  forgot: { h: "Forgot your password?", note: "Enter your email and we will send you a six digit code.", go: "Send the code", busy: "Sending", none: "This copy of KAIROS cannot send emails yet, so a password cannot be replaced here.", other: "Remembered it?", otherGo: "Sign in" },
  code: { h: "Check your email", sent: "If {x} can be used, a six digit code is on its way. Look in spam as well.", window: "This copy of KAIROS runs on your own computer and has no mail account yet. The code is in the window the site was started from.", label: "Six digit code", busy: "Checking the code", right: "That is right. Opening KAIROS.", again: "Send a new code", wait: "New code in {n} s", resent: "A new code is on its way. The old one no longer works.", other: "Wrong address?", otherGo: "Change it" },
  fresh: { h: "Choose a new password", note: "You will be signed out on every other phone and computer.", go: "Save and sign in", busy: "Saving" },
  strength: { weak: "Weak: easy to guess", fair: "Fair: longer is better", strong: "Strong" },
  words: { in: ["Welcome", "back"], morning: ["Good", "morning"], day: ["Good", "day"], evening: ["Good", "evening"], forgot: ["It", "happens"], fresh: ["New", "key"], weak: ["Weak"], fair: ["Fair"], strong: ["Strong"], done: ["Come", "in"] },
  none: { h: "Accounts are not open yet", note: "Sign-in has not been set up on this copy of KAIROS." },
  wrong: {
    email: "Enter an email address, like name@example.com.", name: "Enter a username.", password: "Enter your password.", short: "Use at least 8 characters.", code: "Enter all six digits.",
    INVALID_EMAIL_OR_PASSWORD: "That email and password do not match. Check both and try again.", matchGoogle: "That email and password do not match. Check both. If you joined with Google, press Continue with Google.", INVALID_OTP: "That code is not right. Check it and try again.", OTP_EXPIRED: "That code is too old. Ask for a new one.", TOO_MANY_ATTEMPTS: "Too many wrong tries. Ask for a new code.",
    PASSWORD_TOO_SHORT: "Use at least 8 characters.", PASSWORD_TOO_COMMON: "That password is one of the first anybody would try. Choose another.", TOO_MANY_CODES: "Too many codes were asked for this email today. Try again tomorrow.", INVALID_EMAIL: "Enter an email address, like name@example.com.", NOT_SET_UP: "Accounts are not set up on this copy of KAIROS yet.",
    busy: "Too many tries. Wait a minute, then try again.", away: "No answer from the site. Check your connection and try again.", google: "Google did not finish signing you in. Try again, or use your email.",
    link: "This email already has an account with a password. Sign in with the password. To use Google as well, first choose a new password with Forgot password: that proves the email is yours.",
    linkNoMail: "This email already has an account with a password. Sign in with the password instead of Google.",
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "This email already has an account. Sign in instead, or use another email.", other: "Something went wrong on our side. Try again.",
  },
  mine: {
    opening: "Opening your farm", openingNote: "Bringing in what you saved.", noOpen: "Your farm could not be opened. Check your connection.", again: "Try again",
    leaves: ["You write something down", "It is saved in your account, in the KAIROS database, with your photos of bills. Nobody else can open it. Delete everything takes it away there too."] as [string, string],
    title: "Saved in your account", note: "What you write down is saved by itself. Only you can see it.", devices: "Sign in on another phone or computer and it is all there. Without a signal you can go on writing; it is saved when the signal is back.",
    states: { saved: "All saved", busy: "Saving", away: "Waiting for the signal", stranger: "Signed out", full: "Not everything fits" }, awayNote: "The last changes are on this device and will be saved when the connection is back. Do not clear the browser until then.", fullNote: "Your account is full, or one photo is too large. Remove old photos of bills to go on saving.",
    bring: "Bring your notes along?", bringNote: "Somebody wrote {what} in the demo on this device. If that was you, they can move into your account.", field: "{n} field", fields: "{n} fields", entry: "{n} money entry", entries: "{n} money entries", and: " and ", yes: "Yes, they are mine", no: "No, start empty",
  },
  me: { open: "Your account", demo: "Demo", demoNote: "You are looking at a sample farm, without an account.", join: "Sign in or create an account", end: "Leave the demo", out: "Sign out", device: "What you write down is saved in your account.", stay: "Your last changes are not saved yet, so you are still signed in. Check your connection and try again." },
};
/** The letter with the code for a new password. `{m}` is the number of minutes it stays good. */
export const mail = { subject: "is your KAIROS code for a new password", lead: "Enter this code to choose a new password.", note: "It works once, for {m} minutes. If you did not ask for it, ignore this email: your password has not changed. KAIROS never asks for this code by phone." };
