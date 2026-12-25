/** Loopback-only worker addresses; the port may be moved by env, the host never. */
const port = (value: string | undefined, fallback: number) => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1024 && n <= 65535 ? n : fallback;
};
export const asrUrl = (path: string) => `http://127.0.0.1:${port(process.env.KAIROS_ASR_PORT, 8791)}${path}`;
export const ttsUrl = (path: string) => `http://127.0.0.1:${port(process.env.KAIROS_TTS_PORT, 8792)}${path}`;
