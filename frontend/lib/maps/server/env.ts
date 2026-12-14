import { readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Dynamic server-only env loader that checks process.env and repo `.env` / `frontend/.env.local`
 * on demand so newly rotated credentials (e.g. PLANET_API_KEY) take effect immediately without rebuilds.
 */
export function readMapEnv(key: string): string {
  const fromProc = process.env[key];
  if (fromProc && fromProc.trim()) return fromProc.trim();

  const cwd = process.cwd();
  const candidates = [
    join(/*turbopackIgnore: true*/ cwd, ".env"),
    join(/*turbopackIgnore: true*/ cwd, ".env.local"),
    join(/*turbopackIgnore: true*/ cwd, "..", ".env"),
  ];

  for (const file of candidates) {
    try {
      const content = readFileSync(file, "utf8");
      for (const rawLine of content.split(/\r?\n/)) {
        const line = rawLine.trim();
        if (!line || line.startsWith("#")) continue;
        const eq = line.indexOf("=");
        if (eq <= 0) continue;
        const k = line.slice(0, eq).trim();
        if (k !== key) continue;
        const val = line.slice(eq + 1).trim().replace(/^["']|["']$/g, "");
        if (val) return val;
      }
    } catch {
      // Missing env file in candidate location is expected.
    }
  }
  return "";
}
