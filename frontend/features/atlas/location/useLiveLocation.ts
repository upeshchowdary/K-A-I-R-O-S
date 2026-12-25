"use client";
import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Live location for the Atlas.
 *
 * - `watchPosition` with high accuracy and no cached fixes, so the dot keeps up as a farmer walks a bund.
 * - Fixes are filtered: a much worse fix right after a good one (a phone briefly falling back to cell towers) is
 *   ignored for 30 s instead of making the dot jump across the village.
 * - Heading comes from the GPS course while moving, and from the compass when the user turns compass mode on
 *   (iOS asks permission for the compass inside the tap, as Safari requires).
 * - Nothing starts without a tap, except when the browser already has the user's permission from an earlier visit.
 */

export type LocateMode = "off" | "locating" | "shown" | "follow" | "compass";

export interface Fix {
  lon: number;
  lat: number;
  accuracyM: number;
  /** degrees clockwise from true north, null when unknown */
  heading: number | null;
  speedMs: number | null;
  altitudeM: number | null;
  at: number;
  /** precise: a satellite fix (≤ 100 m). approximate: Wi-Fi, cell or IP position. */
  quality: "precise" | "approximate";
}

export type LocateError = "denied" | "unavailable" | "timeout" | "unsupported" | "insecure";

const WORSE_FACTOR = 3;
const KEEP_GOOD_MS = 30_000;

type OrientationEventIOS = DeviceOrientationEvent & { webkitCompassHeading?: number };
type OrientationCtor = typeof DeviceOrientationEvent & { requestPermission?: () => Promise<"granted" | "denied"> };

export function useLiveLocation() {
  const [mode, setModeState] = useState<LocateMode>("off");
  const [fix, setFix] = useState<Fix | null>(null);
  const [error, setError] = useState<LocateError | null>(null);
  const [compass, setCompass] = useState<number | null>(null);
  const watchRef = useRef<number | null>(null);
  const bestRef = useRef<Fix | null>(null);
  const modeRef = useRef<LocateMode>("off");

  const setMode = useCallback((m: LocateMode) => {
    modeRef.current = m;
    setModeState(m);
  }, []);

  const onPosition = useCallback(
    (pos: GeolocationPosition) => {
      const c = pos.coords;
      const next: Fix = {
        lon: c.longitude,
        lat: c.latitude,
        accuracyM: Math.max(1, Math.round(c.accuracy || 999)),
        heading: c.heading !== null && Number.isFinite(c.heading) && (c.speed ?? 0) > 0.6 ? c.heading : null,
        speedMs: c.speed !== null && Number.isFinite(c.speed) ? c.speed : null,
        altitudeM: c.altitude !== null && Number.isFinite(c.altitude) ? c.altitude : null,
        at: pos.timestamp || Date.now(),
        quality: (c.accuracy || 999) <= 100 ? "precise" : "approximate",
      };
      const best = bestRef.current;
      if (best && next.at - best.at < KEEP_GOOD_MS && next.accuracyM > best.accuracyM * WORSE_FACTOR && next.accuracyM > 25) return;
      bestRef.current = next;
      setFix(next);
      setError(null);
      if (modeRef.current === "locating") setMode("follow");
    },
    [setMode],
  );

  const onError = useCallback(
    (err: GeolocationPositionError) => {
      // a timeout after a good fix is not an error worth showing: keep the last dot and keep watching
      if (err.code === err.TIMEOUT && bestRef.current) return;
      setError(err.code === err.PERMISSION_DENIED ? "denied" : err.code === err.POSITION_UNAVAILABLE ? "unavailable" : "timeout");
      if (err.code === err.PERMISSION_DENIED) {
        if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
        watchRef.current = null;
        setMode("off");
      } else if (!bestRef.current) {
        setMode("off");
      }
    },
    [setMode],
  );

  const ensureWatch = useCallback(() => {
    if (typeof window === "undefined") return false;
    if (!window.isSecureContext) {
      setError("insecure");
      return false;
    }
    if (!("geolocation" in navigator)) {
      setError("unsupported");
      return false;
    }
    if (watchRef.current === null) {
      watchRef.current = navigator.geolocation.watchPosition(onPosition, onError, { enableHighAccuracy: true, maximumAge: 0, timeout: 20_000 });
    }
    return true;
  }, [onError, onPosition]);

  const stop = useCallback(() => {
    if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
    watchRef.current = null;
    bestRef.current = null;
    setFix(null);
    setCompass(null);
    setMode("off");
  }, [setMode]);

  /** Asks the compass for permission when the platform needs it (iOS), inside the user's tap. */
  const enableCompass = useCallback(async () => {
    const Ctor = (typeof DeviceOrientationEvent !== "undefined" ? DeviceOrientationEvent : null) as OrientationCtor | null;
    if (!Ctor) return false;
    if (typeof Ctor.requestPermission === "function") {
      try {
        return (await Ctor.requestPermission()) === "granted";
      } catch {
        return false;
      }
    }
    return true;
  }, []);

  /**
   * The location button: off → follow (centre on me and keep up) → compass (also turn the map with the phone,
   * only on devices with a compass) → shown (stop following, keep the dot). A pan by the user drops follow to shown.
   */
  const cycle = useCallback(async () => {
    const m = modeRef.current;
    if (m === "off" || m === "shown") {
      if (!ensureWatch()) return;
      setMode(bestRef.current ? "follow" : "locating");
      return;
    }
    if (m === "follow") {
      const coarse = window.matchMedia("(pointer: coarse)").matches;
      if (coarse && (await enableCompass())) {
        setMode("compass");
        return;
      }
      setMode("shown");
      return;
    }
    if (m === "compass") {
      setCompass(null);
      setMode("shown");
      return;
    }
  }, [enableCompass, ensureWatch, setMode]);

  /** Locate once and follow; used by the assistant's "show my location" and the first visit. */
  const locate = useCallback(() => {
    if (!ensureWatch()) return;
    setMode(bestRef.current ? "follow" : "locating");
  }, [ensureWatch, setMode]);

  /** The user moved the map by hand: keep the dot, stop chasing it. */
  const release = useCallback(() => {
    if (modeRef.current === "follow" || modeRef.current === "compass") {
      setCompass(null);
      setMode("shown");
    }
  }, [setMode]);

  // compass readings, only while compass mode is on
  useEffect(() => {
    if (mode !== "compass") return;
    let last = 0;
    const handler = (e: Event) => {
      const ev = e as OrientationEventIOS;
      let h: number | null = null;
      if (typeof ev.webkitCompassHeading === "number") h = ev.webkitCompassHeading;
      else if (ev.absolute && typeof ev.alpha === "number") h = (360 - ev.alpha) % 360;
      if (h === null) return;
      const now = performance.now();
      if (now - last < 60) return; // ~16 updates a second is smooth; more only burns battery
      last = now;
      // account for the screen being turned to landscape
      const angle = (screen.orientation?.angle ?? 0) as number;
      setCompass((h + angle + 360) % 360);
    };
    const evName = "ondeviceorientationabsolute" in window ? "deviceorientationabsolute" : "deviceorientation";
    window.addEventListener(evName, handler, true);
    return () => window.removeEventListener(evName, handler, true);
  }, [mode]);

  // returning visitors who already allowed location get their dot without a tap (the camera does not move)
  useEffect(() => {
    let live = true;
    const perms = (navigator as Navigator & { permissions?: Permissions }).permissions;
    if (!perms?.query) return;
    perms
      .query({ name: "geolocation" as PermissionName })
      .then((st) => {
        if (live && st.state === "granted" && modeRef.current === "off" && ensureWatch()) setMode("shown");
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [ensureWatch, setMode]);

  useEffect(
    () => () => {
      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
    },
    [],
  );

  return { mode, fix, error, compass, cycle, locate, release, stop, clearError: () => setError(null) };
}
