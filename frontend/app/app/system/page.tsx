"use client";
/**
 * Backend System, Consent Governance, Background Jobs & Evidence Vault Hub.
 * Connects directly to `src/farmmargin/api/v1/` endpoints (`health`, `capabilities`, `me`,
 * `consents`, `jobs` + SSE, `evidence`) when running, with honest offline Demo fallback.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { Activity, ArrowUpRight, Database, FileLock2, Play, RefreshCw, ShieldCheck, XCircle } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { SectionHead, Status, Notice } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { farmApi, API_BASE, type Capabilities, type HealthReady, type MemberProfile } from "@/lib/api/client";
import { useDemo } from "@/lib/store";
import { usePageControl } from "@/lib/assistant/store";
import { useI18n } from "@/lib/i18n";

const PILOT_MATRIX = [
  { id: "F01", label: "Living Farm Digital Twin", route: "/app/farm" },
  { id: "F02", label: "Alternative Future Simulator", route: "/app/farm/scenarios" },
  { id: "F03", label: "Purchase Firewall & Receipts", route: "/app/inputs/check" },
  { id: "F04", label: "Markets & Harvest Timing", route: "/app/markets/harvest" },
  { id: "F05", label: "Collective Group Buying", route: "/app/inputs/groups" },
  { id: "F06", label: "Causal Farmer Knowledge", route: "/app/knowledge" },
  { id: "F07", label: "Profit Attribution & Ledger", route: "/app/money" },
  { id: "F08", label: "Regional Supply Outlook", route: "/app/markets/supply" },
  { id: "F09", label: "Voice-First Farm Manager", route: "/app/ask" },
  { id: "F10", label: "Human-Approved Execution", route: "/app/actions" },
  { id: "F11", label: "Government Scheme Eligibility", route: "/app/schemes" },
];

export default function SystemPage() {
  const jobs = useDemo((s) => s.jobs);
  const addJob = useDemo((s) => s.addJob);
  const updateJob = useDemo((s) => s.updateJob);
  const consents = useDemo((s) => s.customConsents);
  const grantConsent = useDemo((s) => s.grantBackendConsent);
  const revokeConsent = useDemo((s) => s.revokeBackendConsent);

  const [actionError, setActionError] = useState<string | null>(null);
  const [probing, setProbing] = useState(false);
  const [connected, setConnected] = useState(false);
  const [ready, setReady] = useState<HealthReady | null>(null);
  const [caps, setCaps] = useState<Capabilities | null>(null);
  const [member, setMember] = useState<MemberProfile | null>(null);
  const [scopeInput, setScopeInput] = useState("market:price-alerts");
  const [purposeInput, setPurposeInput] = useState("Receive verified mandi threshold alerts");
  const [evidenceId, setEvidenceId] = useState("ev-calendar-kharif-01");
  const [evidenceOut, setEvidenceOut] = useState<string | null>(null);
  const [checkedAt, setCheckedAt] = useState<Date | null>(null);
  const { d, locale } = useI18n();

  const probe = async () => {
    setProbing(true);
    const [rReady, rCaps, rMe] = await Promise.all([farmApi.healthReady(), farmApi.capabilities(), farmApi.me()]);
    setConnected(rReady.connected || rCaps.connected);
    setReady(rReady.data);
    setCaps(rCaps.data);
    setMember(rMe.data);
    setCheckedAt(new Date());
    setProbing(false);
  };

  usePageControl("system", (patch) => {
    if (patch.probe === true) void probe();
  });

  useEffect(() => {
    let alive = true;
    Promise.all([farmApi.healthReady(), farmApi.capabilities(), farmApi.me()]).then(([rReady, rCaps, rMe]) => {
      if (!alive) return;
      setConnected(rReady.connected || rCaps.connected);
      setReady(rReady.data);
      setCaps(rCaps.data);
      setMember(rMe.data);
      setCheckedAt(new Date());
    });
    return () => { alive = false; };
  }, []);

  /** In Connected mode a failed call changes nothing locally and says why. Demo mode (no API address) keeps its labelled local behaviour. */
  const refused = (res: { ok: boolean; state: string; error?: string }): boolean => {
    if (!API_BASE || res.ok) { setActionError(null); return false; }
    setActionError(res.state === "unauthorized" ? "Sign-in is required for this action. Nothing was recorded." : `The API did not accept this (${res.error ?? res.state}). Nothing was recorded.`);
    return true;
  };

  const handleGrantConsent = async (e: React.FormEvent) => {
    e.preventDefault();
    const res = await farmApi.grantConsent({ scope: scopeInput, purpose: purposeInput });
    if (refused(res)) return;
    grantConsent({
      id: res.data?.consent_id ?? `cns-${Date.now().toString(36)}`,
      scope: scopeInput,
      purpose: purposeInput,
      grantedAt: new Date().toISOString().slice(0, 10),
      active: true,
    });
  };

  const handleRevoke = async (id: string) => {
    const res = await farmApi.revokeConsent(id);
    if (refused(res)) return;
    revokeConsent(id);
  };

  const handleStartJob = async () => {
    const activeConsent = consents.find((c) => c.active)?.id ?? "cns-outcome-agg";
    const key = `rev-${Date.now()}`;
    const res = await farmApi.requestConsentReview({ consent_id: activeConsent, note: "Manual verification pass" }, key);
    if (refused(res)) return;
    const jobId = res.data?.job_id ?? `job-${Date.now().toString(36)}`;
    addJob({
      id: jobId,
      kind: "consent-review",
      status: res.ok ? "queued" : "running",
      note: res.connected ? "Submitted to FastAPI job queue" : "Running locally in illustrative demo mode (backend offline)",
      createdAt: new Date().toISOString().slice(11, 19),
      source: res.connected ? "backend" : "demo",
    });
    if (!res.connected) {
      setTimeout(() => updateJob(jobId, "succeeded"), 1400);
    }
  };

  const handleCancelJob = async (id: string) => {
    await farmApi.cancelJob(id);
    updateJob(id, "cancelled");
  };

  const handleLookupEvidence = async () => {
    const res = await farmApi.getEvidence(evidenceId.trim());
    // Never fabricate an evidence descriptor: show exactly what the API answered.
    setEvidenceOut(
      JSON.stringify(
        res.ok && res.data
          ? res.data
          : { state: res.state, status: res.status ?? null, error: res.error ?? null, request_id: res.requestId ?? null },
        null,
        2,
      ),
    );
  };

  const sysState = connected ? "ok" : API_BASE ? "bad" : "demo";
  const rawChecks = ready?.checks;
  const checks: [string, { ok?: boolean; detail?: string }][] = Array.isArray(rawChecks)
    ? rawChecks.map((c) => [c.dependency, { ok: String(c.status).toUpperCase() === "OK", detail: c.detail }])
    : rawChecks ? Object.entries(rawChecks) : [];
  return (
    <>
      <PageHeader
        actions={
          <TactileButton variant="secondary" busy={probing} onClick={probe}>
            <RefreshCw aria-hidden width={16} /> Re-probe API
          </TactileButton>
        }
      />
    <div className="wrap stack">
      {/* a status page: one summary line, the facts behind it, then each service with its own state */}
      <section className="sys" data-state={sysState} aria-labelledby="sys-h">
        <div className="sys-head">
          <span className="sys-dot" aria-hidden />
          <div className="sys-copy">
            <h2 id="sys-h" className="sys-title">{connected ? "FastAPI backend reachable" : API_BASE ? "FastAPI backend unavailable" : "No API address configured: workspace is in Demo mode"}</h2>
            <p className="sys-body">
              {connected
                ? `Connected to ${API_BASE} (${caps?.mode ?? "demo"} mode). Identity-protected calls need a signed-in user; until one exists they report "unauthorized" instead of showing sample values.`
                : API_BASE
                  ? "The API did not answer in time. Nothing on this page is substituted with sample values."
                  : "Set NEXT_PUBLIC_API_BASE_URL at build time to use Connected mode. Demo pages keep using clearly labelled illustrative fixtures."}
            </p>
          </div>
          <dl className="sys-facts">
            <div><dt>{d.sysPage.mode}</dt><dd>{connected ? d.sysPage.modeConnected : d.sysPage.modeDemo}</dd></div>
            <div><dt>{d.sysPage.api}</dt><dd className="mono">{API_BASE || d.sysPage.apiNone}</dd></div>
            <div><dt>{d.sysPage.checked}</dt><dd className="num">{probing || !checkedAt ? d.sysPage.checking : checkedAt.toLocaleTimeString(locale === "en" ? "en-IN" : locale, { hour: "2-digit", minute: "2-digit", second: "2-digit" })}</dd></div>
          </dl>
        </div>
      </section>

      <section className="sys-sec" aria-labelledby="svc-h">
        <header className="sys-sec-h"><h2 id="svc-h">{d.sysPage.services}</h2><p>{d.sysPage.servicesSub}</p></header>
        <ul className="sys-svc">
          <li data-tone={connected ? (checks.every(([, v]) => v.ok) ? "ok" : "warn") : "none"}>
            <span className="sys-ico"><Activity aria-hidden /></span>
            <span className="sys-n">Runtime Health<small>{checks.length ? checks.map(([k, v]) => `${k}: ${v.ok ? "ok" : "down"}`).join(" · ") : "Postgres / PostGIS / pgvector & Valkey probed when backend online."}</small></span>
            <Status tone={connected ? (checks.every(([, v]) => v.ok) ? "ok" : "warn") : "none"}>{connected ? (ready?.status ?? "Healthy") : "Demo Mode"}</Status>
          </li>
          <li data-tone={member ? "ok" : "none"}>
            <span className="sys-ico"><ShieldCheck aria-hidden /></span>
            <span className="sys-n">Identity Scope<small className="mono">{member ? `tenant: ${member.tenant_id}` : "scope: single-tenant demo workspace"}</small></span>
            <Status tone={member ? "ok" : "none"}>{member ? member.role : "Demo Farmer"}</Status>
          </li>
          <li data-tone={caps?.product_ready ? "ok" : "info"}>
            <span className="sys-ico"><Database aria-hidden /></span>
            <span className="sys-n">Product Readiness<small>{caps?.mode ? `FARMMARGIN_MODE=${caps.mode}` : "FARMMARGIN_MODE=demo · Provisional scope"}</small></span>
            <Status tone={caps?.product_ready ? "ok" : "info"}>{caps?.product_ready ? "Ready" : "Stage 01 Demo"}</Status>
          </li>
        </ul>
      </section>

      <section className="sys-sec" aria-labelledby="cap-h">
        <header className="sys-sec-h">
          <h2 id="cap-h">{d.sysPage.capabilities}</h2>
          <p>{d.sysPage.capabilitiesSub}</p>
          <span className="sys-count num">{d.sysPage.available.replace("{n}", String(PILOT_MATRIX.filter((r) => caps?.features?.[r.id]?.status === "AVAILABLE").length)).replace("{total}", String(PILOT_MATRIX.length))}</span>
        </header>
        <ul className="sys-caps">
          {PILOT_MATRIX.map((row) => {
            const st = caps?.features?.[row.id]?.status ?? "UNAVAILABLE";
            const on = st === "AVAILABLE";
            return (
              <li key={row.id}>
                <Link href={row.route} className="sys-cap" data-on={on || undefined}>
                  <span className="sys-cap-id mono">{row.id}</span>
                  <span className="sys-cap-n">{row.label}</span>
                  <span className="sys-cap-st"><i aria-hidden />{st}</span>
                  <ArrowUpRight aria-hidden className="sys-cap-go" />
                </Link>
              </li>
            );
          })}
        </ul>
      </section>

      <header className="sys-sec-h sys-sec-h-solo"><h2>{d.sysPage.controls}</h2><p>{d.sysPage.controlsSub}</p></header>
      {actionError ? <Notice tone="info" title="Action not completed">{actionError}</Notice> : null}

      <div className="grid-2">
        <section className="surface surface-pad stack">
          <SectionHead
            title="Purpose-scoped consents"
            sub="Explicit opt-in / revocation ledger (/api/v1/consents)"
          />
          <form onSubmit={handleGrantConsent} className="stack" style={{ gap: 12 }}>
            <div className="form-grid">
              <label className="fld">
                <span className="label">Scope</span>
                <input className="input" value={scopeInput} onChange={(e) => setScopeInput(e.target.value)} required />
              </label>
              <label className="fld">
                <span className="label">Purpose</span>
                <input className="input" value={purposeInput} onChange={(e) => setPurposeInput(e.target.value)} required />
              </label>
            </div>
            <div>
              <TactileButton type="submit" variant="primary" size="sm" tactical>Grant scoped consent</TactileButton>
            </div>
          </form>
          <ul className="row-list">
            {consents.map((c) => (
              <li key={c.id} className="row-item" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                <div>
                  <span style={{ fontWeight: 700 }}>{c.scope}</span>{" "}
                  <Status tone={c.active ? "ok" : "none"}>{c.active ? "Active" : "Revoked"}</Status>
                  <div className="meta">{c.purpose} · Granted {c.grantedAt}</div>
                </div>
                {c.active && (
                  <TactileButton variant="danger" size="sm" onClick={() => handleRevoke(c.id)}>Revoke</TactileButton>
                )}
              </li>
            ))}
          </ul>
        </section>

        <section className="surface surface-pad stack">
          <SectionHead
            title="Background jobs & SSE stream"
            sub="Idempotent consent-review queue (/api/v1/jobs)"
            action={
              <TactileButton variant="primary" size="sm" onClick={handleStartJob}>
                <Play aria-hidden width={14} /> Run consent review
              </TactileButton>
            }
          />
          {jobs.length === 0 ? (
            <p className="meta">No jobs queued in this session yet. Click &ldquo;Run consent review&rdquo; to dispatch a review job.</p>
          ) : (
            <ul className="row-list">
              {jobs.map((j) => (
                <li key={j.id} className="row-item" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
                  <div>
                    <span className="mono" style={{ fontWeight: 700 }}>{j.id}</span>{" "}
                    <Status tone={j.status === "succeeded" ? "ok" : j.status === "cancelled" ? "bad" : "info"}>{j.status}</Status>
                    <div className="meta">{j.note} · {j.createdAt}</div>
                  </div>
                  {(j.status === "queued" || j.status === "running") && (
                    <TactileButton variant="quiet" size="sm" onClick={() => handleCancelJob(j.id)}>
                      <XCircle aria-hidden width={14} /> Cancel
                    </TactileButton>
                  )}
                </li>
              ))}
            </ul>
          )}

          <hr className="rule-gold" style={{ border: 0 }} />
          <SectionHead title="Encrypted evidence vault" sub="Inspect SHA-256 artifact / evidence metadata (/api/v1/evidence)" />
          <div className="form-actions">
            <input className="input" style={{ flex: 1 }} value={evidenceId} onChange={(e) => setEvidenceId(e.target.value)} aria-label="Evidence ID" />
            <TactileButton variant="secondary" size="sm" onClick={handleLookupEvidence}>
              <FileLock2 aria-hidden width={15} /> Lookup evidence
            </TactileButton>
          </div>
          {evidenceOut && (
            <pre className="mono" style={{ padding: 14, borderRadius: 12, background: "var(--paper-recessed)", overflowX: "auto", fontSize: 12.5 }}>
              {evidenceOut}
            </pre>
          )}
        </section>
      </div>

    </div>
    </>
  );
}
