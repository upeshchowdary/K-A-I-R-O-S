"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { localJson } from "@/lib/api/client";
import type { SavedFarm, SavedField, SessionAccount } from "@/lib/maps/types";

export interface FieldStats {
  source: string;
  resolutionM: number;
  points: { date: string; ndviMean: number | null; ndmiMean: number | null; eviMean: number | null; ndreMean: number | null; validPct: number; status: string }[];
  error?: string;
}

/** The signed-in account and its saved farms and fields (PostGIS, per tenant), plus a field's crop-health series. */
export function useFields(healthFailed: string) {
  const [account, setAccount] = useState<SessionAccount | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [farms, setFarms] = useState<SavedFarm[]>([]);
  const [fields, setFields] = useState<SavedField[]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [stats, setStats] = useState<FieldStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const statsSeq = useRef(0);

  const refresh = useCallback(async (): Promise<SavedField[]> => {
    const s = await localJson<{ authenticated: boolean; account: SessionAccount | null }>("/api/auth/session");
    const acc = s.data?.account ?? null;
    setAccount(acc);
    if (!acc) {
      setFarms([]);
      setFields([]);
      return [];
    }
    const f = await localJson<{ farms: SavedFarm[]; fields: SavedField[] }>("/api/farms/fields");
    if (f.ok && f.data) {
      setFarms(f.data.farms);
      setFields(f.data.fields);
      return f.data.fields;
    }
    return [];
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => void refresh(), 0);
    return () => window.clearTimeout(t);
  }, [refresh]);

  const auth = useCallback(
    async (path: string, body: unknown, fallback: string) => {
      setAuthBusy(true);
      setAuthError(null);
      const res = await localJson(path, { method: "POST", body: JSON.stringify(body) });
      setAuthBusy(false);
      if (!res.ok) {
        setAuthError(res.error ?? fallback);
        return;
      }
      await refresh();
    },
    [refresh],
  );

  const loadStats = useCallback(
    (field: SavedField) => {
      setStats(null);
      setStatsLoading(true);
      const my = ++statsSeq.current;
      void localJson<FieldStats>("/api/maps/satellite/stats", { method: "POST", body: JSON.stringify({ ring: field.ring, days: 75 }) })
        .then((r) => {
          if (my !== statsSeq.current) return;
          setStats(r.ok && r.data ? r.data : { source: "", resolutionM: 10, points: [], error: r.error ?? healthFailed });
        })
        .finally(() => my === statsSeq.current && setStatsLoading(false));
    },
    [healthFailed],
  );

  return {
    account,
    setAccount,
    authBusy,
    authError,
    farms,
    fields,
    selectedId,
    setSelectedId,
    stats,
    statsLoading,
    loadStats,
    refresh,
    demoLogin: (role: "primary" | "tester") => auth("/api/auth/login", { demoRole: role }, "Sign-in failed"),
    login: (email: string, password: string) => auth("/api/auth/login", { email, password }, "Invalid credentials"),
    register: (name: string, email: string, password: string) => auth("/api/auth/register", { name, email, password }, "Registration failed"),
    logout: async () => {
      setAuthBusy(true);
      await localJson("/api/auth/logout", { method: "POST" });
      setAuthBusy(false);
      setSelectedId(null);
      await refresh();
    },
  };
}
