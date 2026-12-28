/**
 * Makes the tables for the site's accounts in a Postgres database, once. Can be run again: it only adds what is missing.
 *   ADMIN_DATABASE_URL=postgres://owner… node scripts/auth/setup.mjs
 * It makes a login `kairos_site` that owns the schema `kairos_site` and can reach nothing else, and writes the address the site should use to
 * ~/.kairos-local/auth-database-url (never printed). Put that line into Vercel as AUTH_DATABASE_URL. Running it again keeps the login's password.
 */
import { randomBytes } from "node:crypto"; import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs"; import { homedir } from "node:os"; import { join } from "node:path";
import { getMigrations } from "better-auth/db/migration"; import pg from "pg";
import { authOptions } from "../../lib/auth/options.ts";

const NAME = "kairos_site", admin = process.env.ADMIN_DATABASE_URL; if (!admin) { console.error("Set ADMIN_DATABASE_URL to the address of the database, with a login that may create roles."); process.exit(1); }
const dir = join(homedir(), ".kairos-local"), file = process.env.AUTH_URL_FILE ?? join(dir, "auth-database-url"); mkdirSync(dir, { recursive: true });
const old = existsSync(file) ? new URL(readFileSync(file, "utf8").trim()) : null, target = new URL(admin), same = old && old.hostname === target.hostname && old.pathname === target.pathname;
const secret = same ? decodeURIComponent(old.password) : randomBytes(24).toString("base64url");
const c = new pg.Client({ connectionString: admin }); await c.connect();
try {
  const known = (await c.query("select 1 from pg_roles where rolname = $1", [NAME])).rowCount;
  await c.query(`${known ? "alter" : "create"} role ${NAME} login password '${secret}'`); // our own random letters, nothing from outside
  await c.query(`grant ${NAME} to current_user`); await c.query(`create schema if not exists ${NAME} authorization ${NAME}`); await c.query(`alter role ${NAME} set search_path = ${NAME}`);
} finally { await c.end(); }
target.username = NAME; target.password = secret; if (/^(prefer|require|verify-ca)$/.test(target.searchParams.get("sslmode") ?? "")) target.searchParams.set("sslmode", "verify-full"); // the server must prove who it is
 const pool = new pg.Pool({ connectionString: target.href, max: 1 });
try {
  const m = await getMigrations(authOptions({ url: "https://setup.invalid", secret: randomBytes(32).toString("hex"), database: pool, send: async () => {} })); await m.runMigrations();
  const t = await pool.query("select table_name from information_schema.tables where table_schema = $1 order by 1", [NAME]); console.log(`Tables in ${NAME}: ${t.rows.map((r) => r.table_name).join(", ")}`);
} finally { await pool.end(); }
writeFileSync(file, target.href + "\n", { mode: 0o600 }); console.log(`The site's own address of the database is in ${file}`);
