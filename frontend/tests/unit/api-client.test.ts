import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const BASE = "https://api.example.test";
type Fetch = typeof fetch;

async function load(env: string | undefined) {
  vi.resetModules();
  vi.unstubAllEnvs();
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", env ?? "");
  vi.stubEnv("NODE_ENV", "production");
  return import("@/lib/api/client");
}
const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

describe("API client", () => {
  const fetchMock = vi.fn<Fetch>();
  beforeEach(() => { fetchMock.mockReset(); vi.stubGlobal("fetch", fetchMock); });
  afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

  it("is not_configured without an address and never calls the network", async () => {
    const { farmApi } = await load(undefined);
    const r = await farmApi.healthLive();
    expect(r).toMatchObject({ ok: false, connected: false, state: "not_configured", data: null });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("sends X-Request-ID, no cookies, no Authorization without a token", async () => {
    const { farmApi } = await load(BASE);
    fetchMock.mockResolvedValue(json(200, { status: "alive" }));
    const r = await farmApi.healthLive();
    expect(r).toMatchObject({ ok: true, state: "ok", data: { status: "alive" } });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${BASE}/api/v1/health/live`);
    const h = new Headers(init!.headers);
    expect(h.get("X-Request-ID")).toMatch(/[0-9a-f-]{8,}/);
    expect(h.has("Authorization")).toBe(false);
    expect(init!.credentials).toBe("omit");
  });

  it("adds the bearer token from the in-memory provider", async () => {
    const { farmApi, setAccessTokenProvider } = await load(BASE);
    setAccessTokenProvider(() => "tok-123");
    fetchMock.mockResolvedValue(json(200, { membership_id: "m", tenant_id: "t", role: "r" }));
    await farmApi.me();
    expect(new Headers(fetchMock.mock.calls[0]![1]!.headers).get("Authorization")).toBe("Bearer tok-123");
  });

  it("reports unauthorized with no data and does not retry", async () => {
    const { farmApi } = await load(BASE);
    fetchMock.mockResolvedValue(json(401, { error: { code: "UNAUTHENTICATED", message: "Sign in", retryable: false, trace_id: "abcdefgh" } }));
    const r = await farmApi.me();
    expect(r).toMatchObject({ ok: false, state: "unauthorized", data: null, status: 401, code: "UNAUTHENTICATED" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("retries a GET on 503 and then succeeds", async () => {
    const { farmApi } = await load(BASE);
    fetchMock.mockResolvedValueOnce(json(503, {})).mockResolvedValueOnce(json(200, { status: "ready" }));
    const r = await farmApi.healthReady();
    expect(r.ok).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not retry a POST without an Idempotency-Key, and retries one that has it", async () => {
    const { farmApi } = await load(BASE);
    fetchMock.mockResolvedValue(json(503, {}));
    const noKey = await farmApi.grantConsent({ scope: "s", purpose: "p" });
    expect(noKey.state).toBe("unavailable");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    fetchMock.mockClear();
    await farmApi.requestConsentReview({ consent_id: "c" }, "11111111-1111-4111-8111-111111111111");
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(new Headers(fetchMock.mock.calls[0]![1]!.headers).get("Idempotency-Key")).toBe("11111111-1111-4111-8111-111111111111");
  });

  it("returns unavailable with no data on a network failure", async () => {
    const { farmApi } = await load(BASE);
    fetchMock.mockRejectedValue(new TypeError("Failed to fetch"));
    const r = await farmApi.capabilities();
    expect(r).toMatchObject({ ok: false, connected: false, state: "unavailable", data: null });
  });

  it("times out a hung request", async () => {
    const { apiFetch } = await load(BASE);
    fetchMock.mockImplementation((_u, init) => new Promise((_res, rej) => init!.signal!.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")))));
    const r = await apiFetch("/api/v1/health/live", { timeoutMs: 20, retries: 0 });
    expect(r).toMatchObject({ state: "unavailable", error: "Request timed out" });
  });

  it("honours caller cancellation without retrying", async () => {
    const { apiFetch } = await load(BASE);
    const ctrl = new AbortController();
    fetchMock.mockImplementation((_u, init) => new Promise((_res, rej) => init!.signal!.addEventListener("abort", () => rej(new DOMException("aborted", "AbortError")))));
    const pending = apiFetch("/api/v1/health/live", { signal: ctrl.signal, timeoutMs: 5000 });
    ctrl.abort();
    const r = await pending;
    expect(r).toMatchObject({ state: "unavailable", error: "Request cancelled", retryable: false });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
