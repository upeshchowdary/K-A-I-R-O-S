# KAIROS Atlas — the live map

The Maps page (`/app/maps`) as its own project. The owner asked for it on 2026-12-21: the old page looked cheap, the map
itself worked badly, 3D was wrong, and the user's location had to be accurate and neat.

## What was wrong with the old map (`components/maps/LiveMap.tsx`, removed)

| Problem | Cause | Atlas |
|---|---|---|
| 3D smeared names and roads | Esri *raster* label and road tiles were draped on the relief | Vector labels and roads (OpenFreeMap) stay upright and sharp at any tilt |
| Labels jumped and lagged | ~200 DOM markers, re-placed only after the map stopped | GPU symbol layers with collision, placed every frame |
| 3D showed almost nothing | SRTM-based AWS DEM, no sky, the camera cut off at the horizon | Copernicus GLO-30 DEM (Mapterhorn), sky and fog, a globe zoomed out, 3D buildings, relief ×1–3 |
| Heights read 1.8× too high | `queryTerrainElevation` includes exaggeration | Divided back; the panel uses Open-Meteo's DEM height |
| Switching the view reset everything | `setStyle` on every switch tore down overlays and the drawing tool | One style; a view change only flips layer visibility |
| Every state change rebuilt all overlays | one 350-line sync function with 20 dependencies | One effect per overlay, idempotent upserts |
| Location was one shot | `getCurrentPosition` once, a fixed blue circle | `watchPosition`, filtered fixes, follow and compass modes, a gliding puck, an accuracy circle in true metres |
| Search hit the wrong Amaravati | Nominatim with no bias, and used while typing (against its policy) | Photon suggestions biased to the map centre, AP first; Nominatim (with outlines) on Enter, AP-preferred |

## Sharpness (2026-12-21, owner: "the maps look blurry")

- Esri has real 0.34 m imagery to zoom 19 over the delta (Vantor Vivid Mosaic Metro, Apr–May 2026, ±8.5 m); the
  first Atlas capped it at 18. Now 19.
- MapLibre chooses raster zoom from CSS pixels, so on a 1.5× or 2× screen each picture was stretched. On such
  screens the imagery source declares 128 px tiles, which makes MapLibre fetch one zoom deeper.
- Tilted views keep detail further toward the horizon (`setSourceTileLodParams`, `LOD` in engine/overlays.ts;
  MapLibre's default is 9.3 levels / 3× tiles). More distant tiles take longer to fill on slow connections.
- In 3D a light relief shade sits on the photograph at far-out zooms only (gone by z13: stronger made it muddy).
- The footer says which picture is on screen: capture date, pixel size, position accuracy (`/api/maps/imagery`,
  Esri's citation layer). A picture two or more years old gets an amber edge.
- The ceiling is the photograph itself: 34 cm per pixel. True 3D buildings and trees need Google's Photorealistic
  3D Tiles (a Google Maps Platform key with billing), not done.

## Structure

```
features/atlas/
  Atlas.tsx            composes everything; the only component the page renders
  atlas.css            all styling, scoped by .atl (Daylight: white pills, hairlines, colour = meaning)
  engine/
    sources.ts         every outside source, URL and credit
    style.ts           the one MapLibre style: imagery + vector map + labels, anchors, sky; applyView()
    overlays.ts        upsertGeoJson / ensureLayer / upsertRasterTiles / upsertImage / terrain / DEM fallback
    useAtlasMap.ts     creates the map once; exposes map, ml, ready, moveend state
    useOverlays.ts     districts, search outline, fields, OSM farmland and canals, wells, air, Earth Engine, Copernicus
  location/
    useLiveLocation.ts watchPosition + filtering + compass; modes off → follow → compass → shown
    puck.ts            the "you are here" marker and accuracy circle
  data/                spot (weather, soil, air, groundwater), satellite passes, fields and account
  draw/useFieldDraw.ts Terra Draw: corners, box, edit, undo/redo, measure
  ui/                  SearchBox, CameraRail (live compass), CursorReadout, Timeline
```

The data panels (`components/maps/EnvironmentInspectorPanel`, `FieldManagerPanel`, `LayerManagerPanel`,
`FieldSaveDialog`, `SpotCard`) and the server routes (`app/api/maps/**`) are shared and unchanged in behaviour.

## Layer stack (bottom to top)

background → imagery *(satellite)* | land, water, roads, hill-shade *(map)* → **anchor.raster** (Earth Engine and
Sentinel overlays) → roads over imagery → **anchor.shapes** (districts, fields, search, location accuracy) →
3D buildings → names → **anchor.points** (wells, air monitors, labels of our own data).

## Sources (browser-side; listed in the CSP in `next.config.ts`)

- Imagery: Esri World Imagery (attribution required).
- Vector map, names, fonts: OpenFreeMap (OpenMapTiles schema, © OpenStreetMap contributors, ODbL).
- Elevation: Mapterhorn terrarium tiles (Copernicus DEM GLO-30); AWS Terrain Tiles as fallback.
- Server-side: Photon (komoot) and Nominatim for search, Earth Engine, Copernicus, Open-Meteo, SoilGrids, CGWB, OpenAQ.

Public deployment still needs `data/reference/licences.yaml` entries for OpenFreeMap, Mapterhorn and Photon (the owner's
decision, as for the other map sources).

## Location, honestly

- The first fix decides the zoom: a GPS fix (≤ 100 m) goes to field zoom; a rough Wi-Fi or IP fix only shows the area
  and says how rough it is. Desktop browsers usually give a rough fix; phones outdoors give a few metres.
- A much worse fix within 30 s of a good one is ignored, so the dot does not jump across the village when a phone
  briefly falls back to cell towers.
- Panning by hand stops following but keeps the dot. On phones a second tap turns the map with the compass (iOS asks
  for the compass inside that tap).
- Nothing starts without a tap unless the browser already has permission from an earlier visit; then the dot shows and
  the camera stays where it is.

## Testing

- `tests/e2e/maps.spec.ts` (4 tests: map, search, location, drawing and saving with tenant isolation, layers, 3D,
  assistant control, no-WebGL fallback, phone overflow).
- In development builds the map is on `window.__atlasMap` for scripts.
