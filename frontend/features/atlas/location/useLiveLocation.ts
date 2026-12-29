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
 * - Opening Maps requests location through the browser's permission flow.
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
  /** Quality groups use the accuracy radius reported by the device. */
  quality: "precise" | "approximate";
}

export type LocateError = "denied" | "unavailable" | "timeout" | "unsupported" | "insecure" | "elsewhere";

/** India, with a little sea around it. A VPN or a location extension can put the phone anywhere, even on the open sea, where there is nothing to show. */
export const inIndia = (lon: number, lat: number) => lon >= 68 && lon <= 97.5 && lat >= 6.5 && lat <= 37.2;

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
      if (![c.longitude, c.latitude, c.accuracy].every(Number.isFinite) || Math.abs(c.latitude) > 90 || Math.abs(c.longitude) > 180 || c.accuracy < 0) return;
      if (bestRef.current && pos.timestamp < bestRef.current.at) return;
      if (!inIndia(c.longitude, c.latitude)) {
        // after a good place this is a slip of the device; before one, there is no place to go to
        if (bestRef.current) return;
        setError("elsewhere");
        if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
        watchRef.current = null;
        setMode("off");
        return;
      }
      const next: Fix = {
        lon: c.longitude,
        lat: c.latitude,
        accuracyM: Math.max(1, Math.ceil(c.accuracy)),
        heading: c.heading !== null && Number.isFinite(c.heading) && (c.speed ?? 0) > 0.6 ? c.heading : null,
        speedMs: c.speed !== null && Number.isFinite(c.speed) ? c.speed : null,
        altitudeM: c.altitude !== null && Number.isFinite(c.altitude) ? c.altitude : null,
        at: pos.timestamp || Date.now(),
        quality: c.accuracy <= 100 ? "precise" : "approximate",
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
      if (err.code === err.PERMISSION_DENIED || !bestRef.current) {
        bestRef.current = null;
        setFix(null);
        if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
        watchRef.current = null;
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
      setError(null);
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
    setError(null);
    if (!ensureWatch()) return;
    setMode(bestRef.current ? "follow" : "locating");
  }, [ensureWatch, setMode]);

  /** The user moved the map by hand: keep the dot, stop chasing it. */
  const release = useCallback(() => {
    if (modeRef.current === "follow" || modeRef.current === "compass" || modeRef.current === "locating") {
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

  useEffect(() => {
    const start = setTimeout(locate, 0);
    return () => {
      clearTimeout(start);
      if (watchRef.current !== null) navigator.geolocation.clearWatch(watchRef.current);
      watchRef.current = null;
    };
  }, [locate]);

  return { mode, fix, error, compass, cycle, locate, release, stop, clearError: () => setError(null) };
}
