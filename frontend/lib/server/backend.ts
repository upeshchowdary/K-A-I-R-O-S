import { parseApiOrigin } from "@/lib/api/origin";

/**
 * Where the KAIROS backend is, as this site's own server sees it. Fixed by the environment, never by a request.
 * Plain http is accepted for this computer only, and never on Vercel.
 */
const origin = (raw: string | undefined) => {
  const parsed = parseApiOrigin(raw, !!process.env.VERCEL);
  return parsed.status === "ok" ? parsed.origin : null;
};

/** The one address to wake, or null when none is set. */
export const backendOrigin = () => origin(process.env.KAIROS_PRICES_URL?.trim() || process.env.NEXT_PUBLIC_API_BASE_URL);

/**
 * Who reads the mandi prices. KAIROS_PRICES_URL set: the backend at that address. Not set, on Vercel: the backend at
 * NEXT_PUBLIC_API_BASE_URL. Not set anywhere else (this computer, Render): the Python script beside this folder.
 */
export function pricesFrom(): { by: "python" } | { by: "backend"; base: string } {
  if (!process.env.KAIROS_PRICES_URL?.trim() && !process.env.VERCEL) return { by: "python" };
  const base = backendOrigin();
  if (!base) throw new Error("The address of the price service is missing or not valid: set KAIROS_PRICES_URL.");
  return { by: "backend", base };
}
