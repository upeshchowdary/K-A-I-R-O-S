/**
 * A WebGL2 context asked for quietly. Creating one is work for the graphics process; the first question put to it blocks the page until
 * that work is done (up to half a second on integrated graphics). So: ask, look away, and come back when it answers.
 */
export async function quietContext(canvas: HTMLCanvasElement, attributes: WebGLContextAttributes): Promise<WebGL2RenderingContext | null> {
  const gl = canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: false, ...attributes }); if (!gl) return null;
  const done = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush();
  for (let i = 0; i < 160; i++) { await new Promise((r) => setTimeout(r, 25)); if (!done || gl.isContextLost() || gl.getSyncParameter(done, gl.SYNC_STATUS) === gl.SIGNALED) break; }
  if (done) gl.deleteSync(done); return gl;
}

/**
 * What this visit has learned about the graphics chip, shared by every scene: 0 is a strong one. A built-in chip starts lower at once, and what one scene
 * finds out the next one begins with, so quality is settled before a scene is seen and never changed in the middle of a scroll.
 */
export const chip = { level: 0, asked: false };
export function learnChip(gl: WebGL2RenderingContext) {
  if (chip.asked) return; chip.asked = true;
  const info = gl.getExtension("WEBGL_debug_renderer_info"), name = info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : "";
  if (/intel|uhd|iris|hd graphics|mali|powervr|adreno \(tm\) [1-6]|radeon\(tm\) graphics|vega [38]|swiftshader|basic render/i.test(name)) chip.level = Math.max(chip.level, 3);
}
