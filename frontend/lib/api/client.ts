/**
 * Typed FarmMargin API client (`src/farmmargin/api/v1/`).
 * Connects gracefully when the FastAPI backend is running (`NEXT_PUBLIC_API_BASE_URL` or localhost:8000);
 * returns a deterministic structured offline/demo envelope otherwise so UI never throws unhandled network errors.
 */

export const API_BASE =
  (typeof process !== "undefined" && process.env.NEXT_PUBLIC_API_BASE_URL) || "http://127.0.0.1:8000";

export interface HealthLive {
  status: string;
  mode?: string;
}

export interface HealthReady {
  status: string;
  checks?: Record<string, { ok?: boolean; detail?: string }>;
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

export interface ApiCallResult<T> {
  ok: boolean;
  connected: boolean;
  data: T | null;
  status?: number;
  error?: string;
}

async function apiFetch<T>(path: string, init?: RequestInit & { timeoutMs?: number }): Promise<ApiCallResult<T>> {
  const ctrl = new AbortController();
  const to = setTimeout(() => ctrl.abort(), init?.timeoutMs ?? 2200);
  try {
    const cleanPath = path.replace(/^\/api\/v1\//, "");
    const res = await fetch(`/api/backend/${cleanPath}`, {
      ...init,
      signal: ctrl.signal,
      headers: { Accept: "application/json", ...(init?.headers ?? {}) },
    });
    const envelope = (await res.json()) as ApiCallResult<T>;
    return envelope;
  } catch (err) {
    const msg = err instanceof Error ? err.message : "Backend offline";
    return { ok: false, connected: false, data: null, error: msg };
  } finally {
    clearTimeout(to);
  }
}

export const farmApi = {
  healthLive: () => apiFetch<HealthLive>("/api/v1/health/live"),
  healthReady: () => apiFetch<HealthReady>("/api/v1/health/ready"),
  capabilities: () => apiFetch<Capabilities>("/api/v1/capabilities"),
  me: () => apiFetch<MemberProfile>("/api/v1/me"),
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
