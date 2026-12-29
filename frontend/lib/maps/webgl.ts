/** True when the browser can run the WebGL map. */
let cachedWebGL: boolean | null = null;
export function hasWebGL(): boolean {
  if (cachedWebGL !== null) return cachedWebGL;
  try {
    const c = document.createElement("canvas");
    const gl = c.getContext("webgl2") || c.getContext("webgl");
    cachedWebGL = !!gl;
    if (gl && "getExtension" in gl) {
      (gl as WebGLRenderingContext).getExtension("WEBGL_lose_context")?.loseContext();
    }
    return cachedWebGL;
  } catch {
    cachedWebGL = false;
    return false;
  }
}
