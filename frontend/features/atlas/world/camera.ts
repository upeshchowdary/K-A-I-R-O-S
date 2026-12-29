import { Matrix4, Vector3 } from "three";

export interface Eye { zoom: number; lat: number; pitch: number; bearing: number; height: number; fov: number }
const ROUND = 40_075_016.686, RAD = Math.PI / 180;

/** How far the map's eye is from the ground in the middle of the picture, in metres. */
export function reach({ zoom, lat, height, fov }: Pick<Eye, "zoom" | "lat" | "height" | "fov">): number {
  const metresPerPixel = (ROUND * Math.cos(lat * RAD)) / (512 * 2 ** zoom);
  return (height / 2 / Math.tan((fov * RAD) / 2)) * metresPerPixel;
}

/** The same eye as the flat map's, as a matrix in a frame whose axes are east, north and up and whose zero is the ground in the middle. */
export function eyeMatrix(e: Eye, out: Matrix4): Matrix4 {
  const p = e.pitch * RAD, b = e.bearing * RAD, far = reach(e);
  const look = new Vector3(Math.sin(b) * Math.sin(p), Math.cos(b) * Math.sin(p), -Math.cos(p));
  const up = new Vector3(Math.sin(b) * Math.cos(p), Math.cos(b) * Math.cos(p), Math.sin(p));
  const right = new Vector3().crossVectors(look, up);
  return out.makeBasis(right, up, look.clone().negate()).setPosition(look.multiplyScalar(-far));
}
