"use client";
import { useState } from "react";
import { Check, Edit3, LogIn, LogOut, Pencil, Plus, Star, Trash2 } from "lucide-react";
import { Status } from "@/components/ui/primitives";
import { TactileButton } from "@/components/ui/MotionPrimitives";
import { fmt, useI18n } from "@/lib/i18n";
import { MIN_CLEAR_PCT, acresAndCents } from "@/lib/maps/agro";
import type { SavedFarm, SavedField, SessionAccount } from "@/lib/maps/types";

interface NdviPoint {
  date: string;
  ndviMean: number | null;
  ndmiMean: number | null;
  eviMean: number | null;
  ndreMean: number | null;
  validPct: number;
  status: string;
}

interface FieldManagerPanelProps {
  account: SessionAccount | null;
  authBusy: boolean;
  authError: string | null;
  onDemoLogin: (role: "primary" | "tester") => Promise<void>;
  onCredentialsLogin: (email: string, password: string) => Promise<void>;
  onRegister: (name: string, email: string, password: string) => Promise<void>;
  onLogout: () => Promise<void>;
  onToggleLocationConsent: (granted: boolean) => Promise<void>;
  farms: SavedFarm[];
  fields: SavedField[];
  selectedFieldId: string | null;
  onSelectField: (field: SavedField) => void;
  onStartDrawPolygon: () => void;
  onEditGeometry: (field: SavedField) => void;
  onEditMetadata: (field: SavedField) => void;
  onSetDefault: (field: SavedField) => Promise<void>;
  onDeleteField: (field: SavedField) => Promise<void>;
  fieldStats: { source: string; resolutionM: number; points: NdviPoint[]; error?: string } | null;
  statsLoading: boolean;
}

export function FieldManagerPanel(props: FieldManagerPanelProps) {
  const {
    account,
    authBusy,
    authError,
    onDemoLogin,
    onCredentialsLogin,
    onRegister,
    onLogout,
    onToggleLocationConsent,
    fields,
    selectedFieldId,
    onSelectField,
    onStartDrawPolygon,
    onEditGeometry,
    onEditMetadata,
    onSetDefault,
    onDeleteField,
    fieldStats,
    statsLoading,
  } = props;

  const [loginMode, setLoginMode] = useState<"closed" | "login" | "register">("closed");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [regName, setRegName] = useState("");
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const { d } = useI18n();
  const t = d.mapUi.fields;
  const selectedField = fields.find((f) => f.id === selectedFieldId) ?? null;
  const area = (acres: number) => {
    const a = acresAndCents(acres);
    return fmt(t.area, { acres: a.acres, cents: a.cents });
  };

  return (
    <div className="stack" style={{ gap: 12 }}>
      {account ? (
        <section className="account">
          <div>
            <p className="card-big">{account.name}</p>
            <p className="fine">{account.email}</p>
          </div>
          <TactileButton variant="quiet" size="sm" onClick={() => void onLogout()} disabled={authBusy}>
            <LogOut aria-hidden width={14} /> {t.logOut}
          </TactileButton>
          <label className="check account-consent">
            <input type="checkbox" checked={account.consentLocation} onChange={(e) => void onToggleLocationConsent(e.target.checked)} />
            <span>{t.remember}</span>
          </label>
        </section>
      ) : (
        <section className="card stack" style={{ gap: 8 }}>
          <h3 className="card-h">{t.signInTitle}</h3>
          <p className="fine">{t.signInBody}</p>
          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            <TactileButton variant="primary" size="sm" onClick={() => setLoginMode((m) => (m === "closed" ? "login" : "closed"))}>
              <LogIn aria-hidden width={14} /> {t.email}
            </TactileButton>
            <TactileButton variant="quiet" size="sm" onClick={() => void onDemoLogin("primary")} disabled={authBusy}>
              {t.demo}
            </TactileButton>
          </div>
          {loginMode !== "closed" && (
            <form
              className="stack"
              style={{ gap: 8 }}
              onSubmit={(e) => {
                e.preventDefault();
                if (loginMode === "login") void onCredentialsLogin(email, password);
                else void onRegister(regName, email, password);
              }}
            >
              {loginMode === "register" && (
                <input className="input" aria-label={t.name} placeholder={t.name} autoComplete="name" value={regName} onChange={(e) => setRegName(e.target.value)} required />
              )}
              <input className="input" type="email" aria-label={t.emailField} placeholder={t.emailField} autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
              <input
                className="input"
                type="password"
                aria-label={t.password}
                placeholder={t.password}
                autoComplete={loginMode === "login" ? "current-password" : "new-password"}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                required
              />
              <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                <TactileButton variant="primary" size="sm" type="submit" disabled={authBusy}>
                  {loginMode === "login" ? t.signIn : t.create}
                </TactileButton>
                <button type="button" className="btn btn-quiet btn-sm" onClick={() => setLoginMode((m) => (m === "login" ? "register" : "login"))}>
                  {loginMode === "login" ? t.newAccount : t.haveAccount}
                </button>
              </div>
            </form>
          )}
        </section>
      )}
      {authError && <p className="card-warn" role="alert">{authError}</p>}

      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8 }}>
        <h3 className="card-h">{fmt(t.mine, { n: fields.length })}</h3>
        <TactileButton variant="primary" size="sm" onClick={onStartDrawPolygon}>
          <Plus aria-hidden width={14} /> {t.draw}
        </TactileButton>
      </div>

      {fields.length === 0 ? (
        <p className="empty-note">{t.empty}</p>
      ) : (
        <ul className="field-list">
          {fields.map((f) => (
            <li key={f.id} data-selected={selectedFieldId === f.id}>
              <button type="button" className="field-pick" onClick={() => onSelectField(f)}>
                <span>
                  <b>{f.name}</b>
                  <small>{[f.farmName, f.crop].filter(Boolean).join(" · ")}</small>
                </span>
                <span className="num">{area(f.areaAcres)}</span>
              </button>
              {selectedFieldId === f.id && (
                <div className="field-actions">
                  <button type="button" className="btn btn-quiet btn-sm" onClick={() => onEditGeometry(f)}>
                    <Edit3 aria-hidden width={13} /> {t.reshape}
                  </button>
                  <button type="button" className="btn btn-quiet btn-sm" onClick={() => onEditMetadata(f)}>
                    <Pencil aria-hidden width={13} /> {t.edit}
                  </button>
                  {f.isDefault ? (
                    <Status tone="ok">{t.isDefault}</Status>
                  ) : (
                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => void onSetDefault(f)}>
                      <Star aria-hidden width={13} /> {t.setDefault}
                    </button>
                  )}
                  {confirmDeleteId === f.id ? (
                    <>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => {
                          void onDeleteField(f);
                          setConfirmDeleteId(null);
                        }}
                      >
                        <Check aria-hidden width={13} /> {t.confirmDelete}
                      </button>
                      <button type="button" className="btn btn-quiet btn-sm" onClick={() => setConfirmDeleteId(null)}>{t.cancel}</button>
                    </>
                  ) : (
                    <button type="button" className="btn btn-quiet btn-sm" aria-label={fmt(t.delete, { name: f.name })} onClick={() => setConfirmDeleteId(f.id)}>
                      <Trash2 aria-hidden width={13} />
                    </button>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}

      {selectedField && (
        <>
          <section className="card">
            <div className="stats">
              <div className="stat">
                <span className="stat-l">{selectedField.name}</span>
                <span className="stat-v num">{area(selectedField.areaAcres)}</span>
                <span className="stat-s">{fmt(t.hectares, { ha: selectedField.areaHectares.toFixed(3) })}</span>
              </div>
              <div className="stat">
                <span className="stat-l">{t.perimeter}</span>
                <span className="stat-v num">{Math.round(selectedField.perimeterM).toLocaleString("en-IN")} m</span>
              </div>
              <div className="stat">
                <span className="stat-l">{t.crop}</span>
                <span className="stat-v">{selectedField.crop || t.noCrop}</span>
                <span className="stat-s">{[selectedField.variety, selectedField.plantingDate].filter(Boolean).join(" · ")}</span>
              </div>
              <div className="stat">
                <span className="stat-l">{t.centre}</span>
                <span className="stat-s num">
                  {selectedField.centroid[1].toFixed(5)}, {selectedField.centroid[0].toFixed(5)}
                </span>
              </div>
            </div>
          </section>
          <section className="card">
            <h3 className="card-h">{t.health}</h3>
            {statsLoading ? (
              <p className="fine" role="status">{t.healthLoading}</p>
            ) : !fieldStats ? (
              <button type="button" className="btn btn-quiet btn-sm" onClick={() => onSelectField(selectedField)}>{t.healthLoad}</button>
            ) : fieldStats.error ? (
              <p className="fine">{fieldStats.error}</p>
            ) : (
              <NdviTrend points={fieldStats.points} />
            )}
          </section>
        </>
      )}
    </div>
  );
}

/** One series, one hue: mean NDVI over time, with the readings available as a table. */
function NdviTrend({ points }: { points: NdviPoint[] }) {
  const { d } = useI18n();
  const t = d.mapUi.fields;
  const known = points
    .filter((p): p is NdviPoint & { ndviMean: number } => p.ndviMean !== null && p.validPct >= MIN_CLEAR_PCT)
    .sort((a, b) => a.date.localeCompare(b.date));
  if (known.length === 0) return <p className="fine">{fmt(t.healthNone, { pct: MIN_CLEAR_PCT })}</p>;
  const first = known[0]!;
  const last = known[known.length - 1]!;
  const t0 = Date.parse(first.date);
  const span = Math.max(1, Date.parse(last.date) - t0);
  const xy = known.map((p) => ({
    p,
    x: known.length === 1 ? 130 : 6 + ((Date.parse(p.date) - t0) / span) * 248,
    y: 76 - Math.max(0, Math.min(1, p.ndviMean)) * 70,
  }));
  const change = last.ndviMean - first.ndviMean;
  return (
    <>
      <p className="card-big">{fmt(t.healthLatest, { v: last.ndviMean.toFixed(2), date: last.date })}</p>
      {known.length > 1 && <p className="fine">{fmt(t.healthChange, { d: `${change >= 0 ? "+" : ""}${change.toFixed(2)}`, date: first.date })}</p>}
      <svg className="trend" viewBox="0 0 280 84" role="img" aria-label={t.health}>
        {[0, 0.5, 1].map((g) => (
          <g key={g}>
            <line x1="0" x2="262" y1={76 - g * 70} y2={76 - g * 70} />
            <text x="280" y={79 - g * 70} textAnchor="end">{g}</text>
          </g>
        ))}
        <polyline points={xy.map((q) => `${q.x},${q.y}`).join(" ")} />
        {xy.map((q) => (
          <circle key={q.p.date} cx={q.x} cy={q.y} r="4">
            <title>{`${q.p.date}: ${q.p.ndviMean.toFixed(2)}`}</title>
          </circle>
        ))}
      </svg>
      <p className="fine">{t.healthNote}</p>
      <details className="trend-table">
        <summary>{t.table}</summary>
        <table className="table">
          <thead>
            <tr>
              <th scope="col">{t.date}</th>
              <th scope="col" className="r">NDVI</th>
              <th scope="col" className="r">{t.moisture}</th>
              <th scope="col" className="r">{t.clear}</th>
            </tr>
          </thead>
          <tbody>
            {[...known].reverse().map((p) => (
              <tr key={p.date}>
                <td>{p.date}</td>
                <td className="r num">{p.ndviMean.toFixed(2)}</td>
                <td className="r num">{p.ndmiMean?.toFixed(2) ?? "—"}</td>
                <td className="r num">{p.validPct}%</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}
