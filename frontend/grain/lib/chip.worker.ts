/** Asks the graphics chip for its name. The answer can take a third of a second while the chip is busy with the page; here nobody waits for it. */
const post = self as unknown as { postMessage(m: string): void };
try {
  const gl = new OffscreenCanvas(1, 1).getContext("webgl2", { powerPreference: "high-performance" }), info = gl?.getExtension("WEBGL_debug_renderer_info");
  post.postMessage(gl && info ? String(gl.getParameter(info.UNMASKED_RENDERER_WEBGL)) : ""); gl?.getExtension("WEBGL_lose_context")?.loseContext();
} catch { post.postMessage(""); }
export {};
