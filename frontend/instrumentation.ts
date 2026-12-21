/**
 * With local voice on, read the market report once at start-up and every 15 minutes after,
 * so a spoken price question answers from memory instead of waiting ~25 s for the provider.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || process.env.KAIROS_LOCAL_VOICE !== "1") return;
  const { latestMarketReport } = await import("@/lib/market-report-server");
  const warm = () => void latestMarketReport().catch(() => {});
  setTimeout(warm, 3_000);
  setInterval(warm, 15 * 60_000).unref?.();
}
