import type { MetadataRoute } from "next";
import { SITE } from "@/lib/site";

/** The pages anybody may read. */
export default function sitemap(): MetadataRoute.Sitemap { return ["", "/features", "/about", "/privacy"].map((p) => ({ url: SITE + p })); }
