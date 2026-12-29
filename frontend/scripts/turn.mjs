/** Runs one heavy command at a time on a small computer: `node scripts/turn.mjs npx tsc --noEmit`. Others wait for their turn. */
import { spawn } from "node:child_process"; import { closeSync, openSync, rmSync, statSync, writeSync } from "node:fs"; import { tmpdir } from "node:os"; import { join } from "node:path";
const lock = join(tmpdir(), "kairos-turn.lock"); const wait = (ms) => new Promise((r) => setTimeout(r, ms));
for (;;) { try { const f = openSync(lock, "wx"); writeSync(f, String(process.pid)); closeSync(f); break; } catch { try { if (Date.now() - statSync(lock).mtimeMs > 8 * 60_000) rmSync(lock, { force: true }); } catch { /* another process took it away first */ } await wait(700 + Math.random() * 600); } }
const free = () => rmSync(lock, { force: true }); process.on("SIGINT", () => { free(); process.exit(130); }); process.on("SIGTERM", () => { free(); process.exit(143); });
const [cmd, ...args] = process.argv.slice(2);
const p = spawn(cmd, args.map((a) => (/[\s"]/.test(a) ? `"${a}"` : a)), { stdio: "inherit", shell: true }); p.on("exit", (c) => { free(); process.exit(c ?? 1); });
