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
 * Tells whether the graphics chip has finished what it was last given. A chip that is still at it gets nothing new: pictures that pile up in front of it come late,
 * and everything else on the page, the scroll itself, waits behind them.
 */
export function turnstile(gl: WebGL2RenderingContext) {
  let mark: WebGLSync | null = null;
  return {
    given() { if (mark) gl.deleteSync(mark); mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0); gl.flush(); },
    free() { if (!mark) return true; if (!gl.isContextLost() && gl.getSyncParameter(mark, gl.SYNC_STATUS) !== gl.SIGNALED) return false; gl.deleteSync(mark); mark = null; return true; },
  };
}

/**
 * What this visit has learned about the graphics chip, shared by every scene: 0 is a strong one. A built-in chip starts lower at once, and what one scene
 * finds out the next one begins with, so quality is settled before a scene is seen and never changed in the middle of a scroll.
 */
export const chip = { level: 0 };
let known: Promise<void> | null = null;
export const learnChip = () => (known ??= learn());
async function learn() {
  const name = await new Promise<string>((ok) => { try { const w = new Worker(new URL("./chip.worker.ts", import.meta.url), { type: "module" }), done = (s: string) => { clearTimeout(late); w.terminate(); ok(s); }, late = setTimeout(() => done(""), 4000); w.onmessage = (e: MessageEvent<string>) => done(e.data); w.onerror = () => done(""); } catch { ok(""); } });
  if (/intel|uhd|iris|hd graphics|mali|powervr|adreno \(tm\) [1-6]|radeon\(tm\) graphics|vega [38]|swiftshader|basic render/i.test(name)) chip.level = Math.max(chip.level, 3);
}
