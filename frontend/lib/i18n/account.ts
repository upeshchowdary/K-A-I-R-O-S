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
    INVALID_EMAIL_OR_PASSWORD: "That email and password do not match. Check both, or get a new password.", INVALID_OTP: "That code is not right. Check it and try again.", OTP_EXPIRED: "That code is too old. Ask for a new one.", TOO_MANY_ATTEMPTS: "Too many wrong tries. Ask for a new code.",
    PASSWORD_TOO_SHORT: "Use at least 8 characters.", INVALID_EMAIL: "Enter an email address, like name@example.com.", NOT_SET_UP: "Accounts are not set up on this copy of KAIROS yet.",
    busy: "Too many tries. Wait a minute, then try again.", away: "No answer from the site. Check your connection and try again.", google: "Google did not finish signing you in. Try again, or use your email.",
    link: "This email already has an account with a password. Sign in with the password. To use Google as well, first choose a new password with Forgot password: that proves the email is yours.",
    USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "This email already has an account. Sign in instead, or use another email.", other: "Something went wrong on our side. Try again.",
  },
  me: { open: "Your account", demo: "Demo", demoNote: "You are looking at a sample farm, without an account.", join: "Sign in or create an account", end: "Leave the demo", out: "Sign out", device: "Your farm book is still kept on this device, not in the account.", stay: "Could not sign out. Check your connection." },
};
/** The letter with the code for a new password. `{m}` is the number of minutes it stays good. */
export const mail = { subject: "is your KAIROS code for a new password", lead: "Enter this code to choose a new password.", note: "It works once, for {m} minutes. If you did not ask for it, ignore this email: your password has not changed. KAIROS never asks for this code by phone." };
