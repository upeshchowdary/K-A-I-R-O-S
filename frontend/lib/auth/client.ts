"use client";
import { createAuthClient } from "better-auth/react";
import { emailOTPClient } from "better-auth/client/plugins";

export const auth = createAuthClient({ basePath: "/api/auth", plugins: [emailOTPClient()] });
/** Where to go after signing in: a farm page of this site, or Today. Anything else in the address is ignored. */
export const safeTo = (to: string | null | undefined) => (to && /^\/app\/[a-z0-9\-/]*$/i.test(to) ? to : "/app/today");
