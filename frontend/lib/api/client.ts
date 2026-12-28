/**
 * Typed FarmMargin API client (`src/farmmargin/api/v1/`).
 * Connects gracefully when the FastAPI backend is running (`NEXT_PUBLIC_API_BASE_URL`; localhost:8000 only in development);
 * otherwise returns an explicit not_configured / unavailable / unauthorized state with NO data, so Connected mode never shows illustrative values.
 */

import { normaliseForecast, normaliseModels, openMeteoUrls, type LiveWeather } from "@/lib/weather";
import { resolveApiOrigin, type ApiOrigin } from "./origin";

const PRODUCTION = process.env.NODE_ENV === "production";
/** Validated at build time (next.config.ts) and again here. Empty string = not configured (never a guessed host). */
const ORIGIN: ApiOrigin = resolveApiOrigin(process.env.NEXT_PUBLIC_API_BASE_URL, PRODUCTION);
export const API_BASE = ORIGIN.status === "ok" ? ORIGIN.origin : "";

export interface HealthLive {
  status: string;
  mode?: string;
}

export interface HealthReady {
  status: string;
  /** the FastAPI backend sends a list ({dependency, status: "OK"}); older builds sent a keyed object */
  checks?: Record<string, { ok?: boolean; detail?: string }> | { dependency: string; status: string; detail?: string }[];
}

export interface Capabilities {
  mode: string;
  product_ready: boolean;
  pilot_scope?: { state?: string; crop?: string; primary_language?: string };
  features?: Record<string, { status: string; reason?: string }>;
}

export interface MemberProfile {
  membership_id: string;
  tenant_id: string;
  role: string;
}

export interface ConsentRecord {
  consent_id: string;
  scope: string;
  purpose: string;
  status: string;
  granted_at: string;
  revoked_at?: string | null;
}

export interface JobRecord {
  job_id: string;
  kind: string;
  status: string;
  created_at?: string;
  updated_at?: string;
}

export interface ArtifactInfo {
  artifact_id: string;
  content_sha256: string;
  content_type?: string;
  size_bytes?: number;
}

/**
 * `state` is explicit so a page can tell apart the cases it must render differently:
 * ok | not_configured | unavailable (network, timeout, 5xx) | unauthorized (401/403) | error (other 4xx).
 * A failed call never carries data: Connected mode must not fall back to illustrative values.
 */
export type ApiState = "ok" | "not_configured" | "unavailable" | "unauthorized" | "error";

export interface ApiCallResult<T> {
  ok: boolean;
  connected: boolean;
  state: ApiState;
  data: T | null;
  status?: number;
  error?: string;
  code?: string;
  retryable?: boolean;
  requestId?: string;
}

type TokenProvider = () => string | null | undefined;
let tokenProvider: TokenProvider | null = null;
/** The identity layer registers a getter; the token stays in memory and is never stored or logged here. */
export function setAccessTokenProvider(provider: TokenProvider | null): void {
  tokenProvider = provider;
}

export interface ApiRequest extends Omit<RequestInit, "signal"> {
  timeoutMs?: number;
  signal?: AbortSignal;
  /** GET/HEAD retry by default; other methods retry only when an Idempotency-Key is sent. */
  retries?: number;
}

const RETRY_STATUS = new Set([502, 503, 504]);
const sleep = (ms: number, signal?: AbortSignal) =>
  new Promise<void>((resolve) => {
    const t = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => { clearTimeout(t); resolve(); }, { once: true });
  });

function requestId(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto ? crypto.randomUUID() : `${Date.now().toString(16)}-${Math.random().toString(16).slice(2, 14)}`;
}

function classify(status: number): ApiState {
  if (status >= 200 && status < 300) return "ok";
  if (status === 401 || status === 403) return "unauthorized";
  return status >= 500 ? "unavailable" : "error";
}

export async function apiFetch<T>(path: string, init: ApiRequest = {}): Promise<ApiCallResult<T>> {
  if (!API_BASE) {
    return { ok: false, connected: false, state: "not_configured", data: null, error: "API address is not configured" };
  }
  const method = (init.method ?? "GET").toUpperCase();
  const headers = new Headers(init.headers);
  headers.set("Accept", "application/json");
  const reqId = requestId();
  headers.set("X-Request-ID", reqId);
  const token = tokenProvider?.();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  const safe = method === "GET" || method === "HEAD";
  const attempts = 1 + Math.max(0, init.retries ?? (safe || headers.has("Idempotency-Key") ? 2 : 0));
  let last: ApiCallResult<T> = { ok: false, connected: false, state: "unavailable", data: null, error: "Backend offline", requestId: reqId };
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (init.signal?.aborted) return { ...last, error: "Request cancelled", retryable: false };
    const ctrl = new AbortController();
    const onAbort = () => ctrl.abort();
    init.signal?.addEventListener("abort", onAbort, { once: true });
    const timer = setTimeout(() => ctrl.abort(), init.timeoutMs ?? 10_000);
    try {
      const res = await fetch(`${API_BASE}${path}`, { ...init, method, headers, signal: ctrl.signal, credentials: "omit", cache: "no-store" });
      const text = await res.text();
      let body: unknown = null;
      try { body = text ? JSON.parse(text) : null; } catch { body = null; }
      const state = classify(res.status);
      const err = (body as { error?: { code?: string; message?: string; retryable?: boolean } } | null)?.error;
      last = {
        ok: res.ok, connected: true, state, status: res.status, requestId: res.headers.get("X-Request-ID") ?? reqId,
        data: res.ok ? (body as T) : null,
        ...(res.ok ? {} : { error: err?.message ?? `HTTP ${res.status}`, code: err?.code, retryable: err?.retryable ?? RETRY_STATUS.has(res.status) }),
      };
      if (res.ok || !RETRY_STATUS.has(res.status)) return last;
    } catch (cause) {
      const cancelled = init.signal?.aborted === true;
      last = { ok: false, connected: false, state: "unavailable", data: null, requestId: reqId, retryable: !cancelled,
        error: cancelled ? "Request cancelled" : ctrl.signal.aborted ? "Request timed out" : cause instanceof Error ? cause.message : "Backend offline" };
      if (cancelled) return last;
    } finally {
      clearTimeout(timer);
      init.signal?.removeEventListener("abort", onAbort);
    }
    if (attempt < attempts - 1) await sleep(250 * 2 ** attempt, init.signal);
  }
  return last;
}

export const farmApi = {
  healthLive: () => apiFetch<HealthLive>("/api/v1/health/live", { timeoutMs: 6000 }),
  healthReady: () => apiFetch<HealthReady>("/api/v1/health/ready"),
  capabilities: () => apiFetch<Capabilities>("/api/v1/capabilities"),
  me: () => apiFetch<MemberProfile>("/api/v1/me"),
  sourceCoverage: () => apiFetch<unknown>("/api/v1/sources/coverage"),
  sourceManifests: () => apiFetch<unknown>("/api/v1/sources/manifests"),
  grantConsent: (payload: { scope: string; purpose: string }) =>
    apiFetch<ConsentRecord>("/api/v1/consents", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload),
    }),
  revokeConsent: (consentId: string) =>
    apiFetch<ConsentRecord>(`/api/v1/consents/${encodeURIComponent(consentId)}/revoke`, { method: "POST" }),
  requestConsentReview: (payload: { consent_id: string; note?: string }, idempotencyKey: string) =>
    apiFetch<JobRecord>("/api/v1/jobs/consent-review", {
      method: "POST",
      headers: { "Content-Type": "application/json", "Idempotency-Key": idempotencyKey },
      body: JSON.stringify(payload),
    }),
  getJob: (jobId: string) => apiFetch<JobRecord>(`/api/v1/jobs/${encodeURIComponent(jobId)}`),
  cancelJob: (jobId: string) => apiFetch<JobRecord>(`/api/v1/jobs/${encodeURIComponent(jobId)}/cancel`, { method: "POST" }),
  getArtifact: (id: string) => apiFetch<ArtifactInfo>(`/api/v1/artifacts/${encodeURIComponent(id)}`),
  getEvidence: (id: string) => apiFetch<Record<string, unknown>>(`/api/v1/evidence/${encodeURIComponent(id)}`),
  jobEventsUrl: (jobId: string) => `${API_BASE}/api/v1/jobs/${encodeURIComponent(jobId)}/events`,
};

export type RegionalSource = "roads" | "noaa_gfs_0p25" | "cdse_sentinel_2_l2a" | "cdse_sentinel_1_grd";

export async function regionalSnapshot(source: RegionalSource, signal: AbortSignal): Promise<unknown> {
  const response = await fetch(`/regional/${source}.json`, { cache: "no-store", signal });
  if (!response.ok) throw new Error("Regional snapshot unavailable");
  return response.json();
}

/** Same-origin reads of the live weather route and the local map layers. */
export async function getLocal(path: string, signal?: AbortSignal): Promise<Response> {
  const response = await fetch(path, { cache: "no-store", signal });
  if (!response.ok) throw new Error(`${path}: ${response.status}`);
  return response;
}

/**
 * The weather at a place, as text. When the server cannot get it (its address is shared with other sites and used up), the
 * visitor's own browser asks Open-Meteo the same question. Warnings and the airport reading still come from the server.
 */
export async function getWeather(lat: number, lon: number): Promise<string> {
  const path = `/api/weather?lat=${lat}&lon=${lon}`, res = await fetch(path, { cache: "no-store" });
  if (res.ok) return res.text();
  if (res.status !== 502) throw new Error(`${path}: ${res.status}`);
  const side = ((await res.json().catch(() => null)) as { side?: Partial<LiveWeather> } | null)?.side;
  const { forecast, models } = openMeteoUrls(Math.round(lat * 100) / 100, Math.round(lon * 100) / 100);
  const ask = async (url: string) => { const r = await fetch(url, { signal: AbortSignal.timeout(15_000), referrerPolicy: "no-referrer" }); if (!r.ok) throw new Error(`Open-Meteo: ${r.status}`); return r.json() as Promise<unknown>; };
  const [main, compare] = await Promise.allSettled([ask(forecast), side?.modelsOk ? Promise.resolve(null) : ask(models)]);
  if (main.status === "rejected") throw main.reason;
  const body: LiveWeather = { ...normaliseForecast(main.value, { lat, lon }, new Date()), models: [], modelsOk: false, alerts: [], alertsOk: false, station: null, ...side };
  if (!body.modelsOk && compare.status === "fulfilled") try { body.models = normaliseModels(compare.value); body.modelsOk = true; } catch { /* shown as not available */ }
  return JSON.stringify(body);
}

/** Asks this site's server to wake the backend. Nobody waits for the answer, and a failure changes nothing on the page. */
export function wakeBackend(): void {
  void fetch("/api/wake", { method: "POST", cache: "no-store", keepalive: true }).catch(() => {});
}

/** Same-origin call to the server-side Groq assistant endpoint (/api/assistant). */
export async function postAssistantTurn<TResp>(body: unknown, signal?: AbortSignal): Promise<TResp> {
  const response = await fetch("/api/assistant", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
    signal,
  });
  return (await response.json()) as TResp;
}

/** Same-origin Eye read (/api/eye): the photo goes to this app's server only. */
export async function postEyePhoto(form: FormData, signal?: AbortSignal): Promise<{ status: number; data: unknown }> {
  const response = await fetch("/api/eye", { method: "POST", body: form, cache: "no-store", signal });
  let data: unknown = null;
  try { data = await response.json(); } catch { data = null; }
  return { status: response.status, data };
}

/** Same-origin JSON call for auth, persisted PostGIS fields, and live geospatial APIs. */
export async function localJson<T>(
  path: string,
  init: RequestInit = {}
): Promise<{ ok: boolean; status: number; data: T | null; error?: string }> {
  const headers = new Headers(init.headers);
  if (init.body && !headers.has("Content-Type")) {
    headers.set("Content-Type", "application/json");
  }
  const response = await fetch(path, {
    ...init,
    headers,
    credentials: "same-origin",
    cache: "no-store",
  });
  const text = await response.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }
  const errObj = parsed as { error?: string; message?: string } | null;
  return {
    ok: response.ok,
    status: response.status,
    data: response.ok ? (parsed as T) : null,
    error: response.ok ? undefined : errObj?.error ?? errObj?.message ?? `HTTP ${response.status}`,
  };
}

/** Same-origin calls to the local voice routes (speech stays on this machine). */
export type VoiceStatus = { asr: boolean; tts: boolean; engines?: { te?: string; en?: string }; voices?: string[] };
export async function voiceStatus(signal?: AbortSignal): Promise<VoiceStatus> {
  try {
    const response = await fetch("/api/voice/status", { cache: "no-store", signal });
    return response.ok ? ((await response.json()) as VoiceStatus) : { asr: false, tts: false };
  } catch {
    return { asr: false, tts: false };
  }
}
export function voiceTranscribe(audio: Blob, language: "auto" | "te" | "en", signal?: AbortSignal): Promise<Response> {
  return fetch("/api/voice/asr", { method: "POST", body: audio, signal, cache: "no-store", headers: { "content-type": "audio/wav", "x-voice-language": language } });
}
export function voiceCommand(body: unknown, signal?: AbortSignal): Promise<Response> {
  return fetch("/api/voice/command", { method: "POST", body: JSON.stringify(body), signal, cache: "no-store", headers: { "content-type": "application/json" } });
}
export function voiceSpeak(text: string, locale: "en" | "te", signal?: AbortSignal): Promise<Response> {
  return fetch("/api/voice/tts", { method: "POST", body: JSON.stringify({ text, locale }), signal, cache: "no-store", headers: { "content-type": "application/json" } });
}

/** Which map pictures Esri has: 1 for each one that exists in a block of `size` by `size`. */
export async function pictureBlock(tiles: string, z: number, row: number, col: number, size: number): Promise<number[]> {
  const r = await fetch(tiles.replace(/tile\/.*$/, `tilemap/${z}/${row}/${col}/${size}/${size}`), { signal: AbortSignal.timeout(8000) });
  if (!r.ok) throw new Error(`pictures: ${r.status}`);
  return ((await r.json()) as { data?: number[] }).data ?? [];
}

/** A file to or from this site's own server: photos of bills and labels. Status 0: no answer. */
export async function localFile(path: string, init: RequestInit = {}): Promise<{ ok: boolean; status: number; blob: Blob | null }> {
  const r = await fetch(path, { ...init, credentials: "same-origin", cache: "no-store" }).catch(() => null);
  return { ok: !!r?.ok, status: r?.status ?? 0, blob: r?.ok ? await r.blob().catch(() => null) : null };
}
