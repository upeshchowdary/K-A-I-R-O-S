import fs from "node:fs";
import path from "node:path";

/**
 * Server-only environment loader for Groq & backend configuration.
 * Never import this module from client components.
 */

let cachedRootEnv: Record<string, string> | null = null;

function loadRootDotEnv(): Record<string, string> {
  if (cachedRootEnv) return cachedRootEnv;
  const out: Record<string, string> = {};
  const candidates = [
    path.resolve(process.cwd(), ".env"),
    path.resolve(process.cwd(), "../.env"),
  ];
  for (const file of candidates) {
    try {
      if (!fs.existsSync(/*turbopackIgnore: true*/ file)) continue;
      const raw = fs.readFileSync(/*turbopackIgnore: true*/ file, "utf8");
      for (const line of raw.split(/\r?\n/)) {
        const trimmed = line.trim();
        if (!trimmed || trimmed.startsWith("#")) continue;
        const idx = trimmed.indexOf("=");
        if (idx <= 0) continue;
        const k = trimmed.slice(0, idx).trim();
        let v = trimmed.slice(idx + 1).trim();
        if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) {
          v = v.slice(1, -1);
        }
        if (k && v && !(k in out)) out[k] = v;
      }
    } catch {
      // Ignore unreadable env paths
    }
  }
  cachedRootEnv = out;
  return out;
}

export function readServerVar(name: string): string | undefined {
  const fromProc = process.env[name]?.trim();
  if (fromProc) return fromProc;
  return loadRootDotEnv()[name]?.trim() || undefined;
}

export interface GroqRuntimeConfig {
  keys: string[];
  model: string;
  fallbackModels: string[];
  backendBaseUrl: string | null;
}

export function getGroqRuntimeConfig(): GroqRuntimeConfig {
  const single = readServerVar("GROQ_API_KEY");
  const multiRaw = readServerVar("GROQ_API_KEYS");
  const seen = new Set<string>();
  const keys: string[] = [];

  for (const candidate of [...(multiRaw ? multiRaw.split(",") : []), ...(single ? [single] : [])]) {
    const k = candidate.trim();
    if (k && !seen.has(k)) {
      seen.add(k);
      keys.push(k);
    }
  }

  const model = readServerVar("GROQ_MODEL") || "openai/gpt-oss-120b";
  const fallbackRaw = readServerVar("GROQ_FALLBACK_MODELS") || "openai/gpt-oss-20b";
  const fallbackModels = fallbackRaw
    .split(",")
    .map((m) => m.trim())
    .filter((m) => m && m !== model);

  const backendBaseUrl =
    readServerVar("API_BASE_URL") ||
    readServerVar("NEXT_PUBLIC_API_BASE_URL") ||
    (process.env.NODE_ENV !== "production" ? "http://127.0.0.1:8000" : null);

  return { keys, model, fallbackModels, backendBaseUrl };
}
