/**
 * With local voice on, read the market report once at start-up and every 15 minutes after,
 * so a spoken price question answers from memory instead of waiting ~25 s for the provider.
 */
export async function register() {
  // The Node-only import must sit inside this exact check: webpack drops the branch from the edge
  // bundle only in this form (an early `return` leaves `node:child_process` in it and the build fails).
  if (process.env.NEXT_RUNTIME === "nodejs") {
    if (process.env.KAIROS_LOCAL_VOICE !== "1") return;
    const { latestMarketReport } = await import("@/lib/market-report-server");
    const warm = () => void latestMarketReport().catch(() => {});
    setTimeout(warm, 3_000);
    setInterval(warm, 15 * 60_000).unref?.();
  }
}
