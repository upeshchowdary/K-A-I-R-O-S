import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";

/** The farm pages need a session and the routes under /api answer the site itself: neither is anything to read for a search engine. */
export default function robots(): MetadataRoute.Robots { return { rules: { userAgent: "*", allow: "/", disallow: ["/api/", "/app/"] }, sitemap: `${SITE}/sitemap.xml` }; }
