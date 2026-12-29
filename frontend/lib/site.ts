import type { Metadata } from "next";

/** The address people see. On Vercel it is the one the project is published at. */
export const SITE = process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}` : "https://kairos-farm.vercel.app";

/** What a chat shows when somebody sends a link to KAIROS. */
export const SHARE = [{ url: "/brand/share.jpg", width: 1200, height: 630, alt: "KAIROS. Ears of ripe paddy bending in the first sunlight." }];

/** A page anybody may find: search engines may list it. Every other page keeps out of them (app/(grain)/layout.tsx). */
export const open = (path: string, title: string, description: string): Metadata => ({ title, description, alternates: { canonical: path }, robots: { index: true, follow: true }, openGraph: { type: "website", siteName: "KAIROS", locale: "en_IN", url: path, title, description, images: SHARE }, twitter: { card: "summary_large_image" } });
