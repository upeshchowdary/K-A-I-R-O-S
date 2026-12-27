import type { Map as MLMap } from "maplibre-gl";
import { pictureBlock } from "@/lib/api/client";
import { IMAGERY, imageryTileSize } from "./sources";

/**
 * The closest photographs exist around the towns of the delta and hardly anywhere else. Asking for them blindly means
 * hundreds of refused requests in most villages, so Esri is asked once per block of ground whether it has them.
 */
const Z = IMAGERY.maxzoom, BLOCK = 16;
/** The map zoom from which a screen like this one can show them. */
const FROM = Z - Math.log2(512 / imageryTileSize()) - 0.5;
const known = new Map<string, Promise<boolean>>();

/** The block of ground a place lies in: its first column and row at the closest zoom. */
export function blockAt(lng: number, lat: number): [col: number, row: number] {
  const n = 2 ** Z, r = (lat * Math.PI) / 180;
  const col = ((lng + 180) / 360) * n, row = ((1 - Math.asinh(Math.tan(r)) / Math.PI) / 2) * n;
  return [Math.floor(col / BLOCK) * BLOCK, Math.floor(row / BLOCK) * BLOCK];
}
function has(lng: number, lat: number): Promise<boolean> {
  const [col, row] = blockAt(lng, lat), key = `${col}/${row}`;
  let job = known.get(key);
  if (!job) {
    job = pictureBlock(IMAGERY.tiles[0], Z, row, col, BLOCK).then((x) => x.length > 0 && x.every((v) => v === 1));
    known.set(key, job);
    job.catch(() => known.delete(key));
  }
  return job;
}

/** Shows the closest photographs on this map wherever they exist, and leaves them alone where they do not. */
export function closest(m: MLMap) {
  let on = false, turn = 0;
  const look = async () => {
    const mine = ++turn, c = m.getCenter();
    const yes = m.getZoom() >= FROM && (await has(c.lng, c.lat).catch(() => false));
    if (mine !== turn || yes === on || !m.style || !m.getLayer("sat-near")) return;
    on = yes;
    m.setLayerZoomRange("sat-near", yes ? FROM : 24, 24);
  };
  m.on("moveend", () => void look());
  m.once("load", () => void look());
}
