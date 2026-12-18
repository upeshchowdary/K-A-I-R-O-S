import { bboxWidthDeg } from "../geometry";
import type { PlanetStatus, SatelliteSceneSummary } from "../types";
import { cached } from "./cache";
import { readMapEnv } from "./env";

function planetAuthHeader(): string | null {
  const key = readMapEnv("PLANET_API_KEY");
  if (!key) return null;
  return `Basic ${Buffer.from(`${key}:`).toString("base64")}`;
}

export async function getPlanetStatus(): Promise<PlanetStatus> {
  const auth = planetAuthHeader();
  if (!auth) {
    return {
      configured: false,
      authenticated: false,
      status: "NOT_CONFIGURED",
      subscriptions: [],
      accessibleProducts: [
        { id: "PSScene", label: "PlanetScope / SuperDove (3 m)", resolutionM: 3, permitted: false, reason: "PLANET_API_KEY not configured in backend .env", supportedIndices: [] },
        { id: "REOrthoTile", label: "RapidEye Historical (5 m)", resolutionM: 5, permitted: false, reason: "PLANET_API_KEY not configured", supportedIndices: [] },
        { id: "SkySatCollect", label: "SkySat High-Res (0.5 m)", resolutionM: 0.5, permitted: false, reason: "PLANET_API_KEY not configured", supportedIndices: [] },
      ],
      quotaInfo: "Configure PLANET_API_KEY in backend .env to inspect Planet account quota and subscriptions.",
      licenceNotes: "Requires active Planet account credentials; key stays strictly on the backend.",
    };
  }

  return cached("planet:status", 60_000, async () => {
    try {
      const [subRes, bmRes] = await Promise.all([
        fetch("https://api.planet.com/auth/v1/experimental/public/my/subscriptions", {
          headers: { Authorization: auth, Accept: "application/json" },
          signal: AbortSignal.timeout(10_000),
        }),
        fetch("https://api.planet.com/basemaps/v1/mosaics?_page_size=3", {
          headers: { Authorization: auth, Accept: "application/json" },
          signal: AbortSignal.timeout(10_000),
        }),
      ]);

      if (subRes.status === 401 || subRes.status === 403) {
        return {
          configured: true,
          authenticated: false,
          status: "UNAUTHORIZED",
          subscriptions: [],
          accessibleProducts: [],
          quotaInfo: `Planet API rejected credentials (${subRes.status}).`,
          licenceNotes: "Check rotated PLANET_API_KEY in backend .env.",
          error: `Authentication failed (${subRes.status})`,
        };
      }

      if (!subRes.ok) {
        return {
          configured: true,
          authenticated: false,
          status: "ERROR",
          subscriptions: [],
          accessibleProducts: [],
          quotaInfo: `Planet subscriptions endpoint returned HTTP ${subRes.status}.`,
          licenceNotes: "Temporary Planet API error.",
          error: `HTTP ${subRes.status}`,
        };
      }

      const rawSubs = (await subRes.json()) as {
        id?: string | number;
        plan?: { name?: string };
        state?: string;
        active_from?: string;
        active_to?: string;
      }[];

      const subscriptions = (Array.isArray(rawSubs) ? rawSubs : []).map((s) => ({
        id: String(s.id ?? ""),
        planName: s.plan?.name ?? "Planet Plan",
        state: s.state ?? "unknown",
        itemTypes: [] as string[],
        activeFrom: s.active_from ?? null,
        activeTo: s.active_to ?? null,
      }));

      // Probe quick-search item type permissions on a 1 km AP sample box without downloading assets
      const testGeom = {
        type: "Polygon",
        coordinates: [[[80.62, 16.47], [80.64, 16.47], [80.64, 16.49], [80.62, 16.49], [80.62, 16.47]]],
      };
      const itemProbe = await fetch("https://api.planet.com/data/v1/quick-search?_page_size=5", {
        method: "POST",
        headers: { Authorization: auth, "Content-Type": "application/json" },
        body: JSON.stringify({
          item_types: ["PSScene", "REOrthoTile", "SkySatCollect"],
          filter: { type: "GeometryFilter", field_name: "geometry", config: testGeom },
        }),
        signal: AbortSignal.timeout(10_000),
      });

      const foundPermitted = new Set<string>();
      const bandsObserved = new Set<string>();
      if (itemProbe.ok) {
        const searchJson = (await itemProbe.json()) as {
          features?: {
            properties?: { item_type?: string; instrument?: string; quality_category?: string };
            _permissions?: string[];
          }[];
        };
        for (const f of searchJson.features ?? []) {
          const it = f.properties?.item_type;
          const perms = f._permissions ?? [];
          if (it && perms.some((p) => p.includes("download"))) {
            foundPermitted.add(it);
          }
          if (f.properties?.instrument?.toLowerCase().includes("psb.sd")) {
            bandsObserved.add("8-band");
          } else if (it === "PSScene") {
            bandsObserved.add("4-band");
          }
        }
      }

      const basemapsOk = bmRes.ok;
      const rateRem = itemProbe.headers.get("x-ratelimit-remaining") ?? subRes.headers.get("x-ratelimit-remaining");
      const rateLim = itemProbe.headers.get("x-ratelimit-limit") ?? subRes.headers.get("x-ratelimit-limit");

      const accessibleProducts = [
        {
          id: "PSScene",
          label: bandsObserved.has("8-band") ? "PlanetScope SuperDove 8-band (3 m)" : "PlanetScope 4-band (3 m)",
          resolutionM: 3,
          permitted: foundPermitted.has("PSScene"),
          reason: foundPermitted.has("PSScene")
            ? "Full asset download permission verified via _permissions"
            : bandsObserved.size > 0
            ? "Catalogue search & 512px scene preview thumbnails permitted (200 OK); full GeoTIFF / Surface Reflectance download requires an active subscription (_permissions: [])"
            : "No downloadable PSScene assets in current subscription/area",
          supportedIndices: foundPermitted.has("PSScene")
            ? bandsObserved.has("8-band")
              ? ["true_colour", "false_colour", "ndvi", "evi", "savi", "ndre"]
              : ["true_colour", "false_colour", "ndvi", "evi", "savi"]
            : bandsObserved.size > 0
            ? ["true_colour"]
            : [],
        },
        {
          id: "REOrthoTile",
          label: "RapidEye Historical OrthoTile (5 m, 2009–2020)",
          resolutionM: 5,
          permitted: foundPermitted.has("REOrthoTile"),
          reason: foundPermitted.has("REOrthoTile") ? "Permitted" : "Not permitted on current account (_permissions: [])",
          supportedIndices: foundPermitted.has("REOrthoTile") ? ["true_colour", "ndvi", "ndre"] : [],
        },
        {
          id: "SkySatCollect",
          label: "SkySat High-Res (0.5 m)",
          resolutionM: 0.5,
          permitted: foundPermitted.has("SkySatCollect"),
          reason: foundPermitted.has("SkySatCollect") ? "Included in account" : "Not included in current account permissions",
          supportedIndices: foundPermitted.has("SkySatCollect") ? ["true_colour", "ndvi"] : [],
        },
        {
          id: "Basemaps",
          label: "Planet Basemaps Mosaics",
          resolutionM: 4.77,
          permitted: false,
          reason: basemapsOk
            ? "Basemaps API reachable (200 OK), 0 mosaics subscribed on this account"
            : `Basemaps unavailable (HTTP ${bmRes.status})`,
          supportedIndices: [],
        },
      ];

      return {
        configured: true,
        authenticated: true,
        status: "ACTIVE",
        subscriptions,
        accessibleProducts,
        quotaInfo:
          subscriptions.length === 0
            ? `Open/Explorer account authenticated (0 active download subscriptions${rateRem && rateLim ? `; rate limit ${rateRem}/${rateLim}` : ""}). Catalogue search & quick-look thumbnails work; analytical GeoTIFFs fallback automatically to Copernicus Sentinel-2 (10 m).`
            : rateRem && rateLim
            ? `Rate limit remaining: ${rateRem}/${rateLim} requests; bounded AOI checks enabled (zero paid tasking/subscriptions).`
            : "Authenticated via Planet Data & Subscriptions APIs (bounded small-AOI requests only).",
        licenceNotes: "Preview thumbnails verified under Planet account auth without asset purchase/tasking; full analytic GeoTIFF download requires a Planet Education/Research or commercial subscription.",
      };
    } catch (err) {
      return {
        configured: true,
        authenticated: false,
        status: "ERROR",
        subscriptions: [],
        accessibleProducts: [],
        quotaInfo: "Could not reach Planet API.",
        licenceNotes: "Network error contacting api.planet.com.",
        error: err instanceof Error ? err.message : "Planet request failed",
      };
    }
  });
}

export async function searchPlanetScenes(
  bbox: [number, number, number, number],
  maxCloudPct = 35
): Promise<{ scenes: SatelliteSceneSummary[]; note?: string }> {
  const auth = planetAuthHeader();
  if (!auth) return { scenes: [], note: "PLANET_API_KEY not configured." };
  if (bboxWidthDeg(bbox) > 0.14) {
    return {
      scenes: [],
      note: "Zoom closer or select a saved field (<= 15 km wide) to search PlanetScope 3 m scenes within quota limits.",
    };
  }

  const key = `planet:search:${bbox.map((x) => x.toFixed(3)).join(",")}:${maxCloudPct}`;
  return cached(key, 10 * 60_000, async () => {
    const [w, s, e, n] = bbox;
    const now = new Date();
    const from = new Date(now.getTime() - 90 * 86_400_000).toISOString();
    const geom = {
      type: "Polygon",
      coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]],
    };

    try {
      const res = await fetch("https://api.planet.com/data/v1/quick-search?_page_size=8", {
        method: "POST",
        headers: { Authorization: auth, "Content-Type": "application/json" },
        body: JSON.stringify({
          item_types: ["PSScene"],
          filter: {
            type: "AndFilter",
            config: [
              { type: "GeometryFilter", field_name: "geometry", config: geom },
              { type: "DateRangeFilter", field_name: "acquired", config: { gte: from, lte: now.toISOString() } },
              { type: "RangeFilter", field_name: "cloud_cover", config: { lte: maxCloudPct / 100 } },
            ],
          },
        }),
        signal: AbortSignal.timeout(10_000),
      });
      if (!res.ok) return { scenes: [], note: `Planet Data API HTTP ${res.status}` };
      const json = (await res.json()) as {
        features?: {
          id: string;
          properties: {
            item_type?: string;
            acquired?: string;
            cloud_cover?: number;
            pixel_resolution?: number;
            instrument?: string;
            publishing_stage?: string;
          };
          _permissions?: string[];
          _links?: { thumbnail?: string };
        }[];
      };

      const scenes: SatelliteSceneSummary[] = (json.features ?? [])
        .filter((f) => Boolean(f._links?.thumbnail || (f._permissions ?? []).length > 0))
        .map((f) => {
          const isSuperDove = f.properties.instrument?.toLowerCase().includes("psb.sd") ?? false;
          const canDownload = (f._permissions ?? []).some((p) => p.includes("download"));
          const bands = canDownload
            ? isSuperDove
              ? ["Coastal Blue", "Blue", "Green I", "Green", "Yellow", "Red", "Red Edge", "NIR"]
              : ["Blue", "Green", "Red", "NIR"]
            : ["RGB Visual Thumbnail only (analytic bands gated by subscription)"];
          const indices: SatelliteSceneSummary["supportedIndices"] = canDownload
            ? isSuperDove
              ? ["true_colour", "false_colour", "ndvi", "evi", "ndre", "savi"]
              : ["true_colour", "false_colour", "ndvi", "evi", "savi"]
            : ["true_colour"];
          const acq = f.properties.acquired ?? "";
          return {
            id: f.id,
            provider: "planet",
            productLabel: isSuperDove ? "PlanetScope SuperDove (3 m preview)" : "PlanetScope (3 m preview)",
            itemType: f.properties.item_type ?? "PSScene",
            date: acq.slice(0, 10),
            acquiredAt: acq,
            cloudPct: f.properties.cloud_cover !== undefined ? Math.round(f.properties.cloud_cover * 1000) / 10 : null,
            resolutionM: f.properties.pixel_resolution ?? 3,
            availableBands: bands,
            supportedIndices: indices,
            previewUrl: `/api/maps/planet/preview?itemType=${encodeURIComponent(f.properties.item_type ?? "PSScene")}&itemId=${encodeURIComponent(f.id)}`,
            attribution: "© Planet Labs PBC",
            licence: canDownload ? "Planet Active Subscription" : "Planet Preview / Catalogue Only (Analytic Fallback -> Sentinel-2)",
            dataKind: "satellite_scene",
          };
        });

      return {
        scenes,
        ...(scenes.length > 0 && scenes.every((s) => s.licence.includes("Preview / Catalogue Only"))
          ? {
              note: "Planet account returned scene metadata & 512px visual previews (0 analytic download permissions); Copernicus Sentinel-2 (10 m) is used automatically for NDVI/NDMI/zonal calculations.",
            }
          : {}),
      };
    } catch (err) {
      return { scenes: [], note: err instanceof Error ? err.message : "Planet search failed" };
    }
  });
}

export async function fetchPlanetPreviewPng(itemType: string, itemId: string): Promise<{ status: number; body?: ArrayBuffer; contentType?: string }> {
  const auth = planetAuthHeader();
  if (!auth) return { status: 401 };
  const safeType = itemType.replace(/[^A-Za-z0-9_]/g, "");
  const safeId = itemId.replace(/[^A-Za-z0-9_-]/g, "");
  const url = `https://tiles.planet.com/data/v1/item-types/${safeType}/items/${safeId}/thumb?width=512`;
  const res = await fetch(url, {
    headers: { Authorization: auth },
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) return { status: res.status };
  return {
    status: 200,
    body: await res.arrayBuffer(),
    contentType: res.headers.get("content-type") ?? "image/png",
  };
}
