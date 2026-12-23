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
