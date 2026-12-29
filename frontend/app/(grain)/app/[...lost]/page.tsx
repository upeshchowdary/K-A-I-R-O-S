import type { Metadata } from "next";
import { notFound } from "next/navigation";

export const metadata: Metadata = { title: "Page not found | KAIROS" };
/** Any other address under /app: answered inside the farm's own frame (not-found.tsx), so somebody signed in is not asked to sign in again. */
export default function Page() { notFound(); }
