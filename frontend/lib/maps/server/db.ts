import { randomBytes, scryptSync } from "node:crypto";
import { Pool } from "pg";
import { readMapEnv } from "./env";

let poolInstance: Pool | null = null;
let schemaPromise: Promise<void> | null = null;

function normalizePostgresUrl(raw: string): string {
  return raw.replace(/^postgresql\+psycopg:\/\//, "postgresql://");
}

export function getPool(): Pool {
  if (poolInstance) return poolInstance;
  const rawUrl = readMapEnv("DATABASE_URL");
  if (!rawUrl) {
    throw new Error("DATABASE_URL is not configured for PostgreSQL/PostGIS persistence");
  }
  poolInstance = new Pool({
    connectionString: normalizePostgresUrl(rawUrl),
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 4_000,
  });
  return poolInstance;
}

export function hashPassword(password: string, saltHex?: string): { hash: string; salt: string } {
  const salt = saltHex ?? randomBytes(16).toString("hex");
  const derived = scryptSync(password, salt, 64).toString("hex");
  return { hash: derived, salt };
}

export async function ensureMapSchema(): Promise<Pool> {
  const pool = getPool();
  if (!schemaPromise) {
    schemaPromise = (async () => {
      const client = await pool.connect();
      try {
        await client.query("CREATE EXTENSION IF NOT EXISTS postgis;");
        await client.query("CREATE SCHEMA IF NOT EXISTS fm_maps;");
        await client.query(`
          CREATE TABLE IF NOT EXISTS fm_maps.accounts (
            id UUID PRIMARY KEY,
            email TEXT NOT NULL UNIQUE,
            name TEXT NOT NULL,
            tenant_id UUID NOT NULL,
            password_hash TEXT NOT NULL,
            password_salt TEXT NOT NULL,
            consent_location BOOLEAN NOT NULL DEFAULT FALSE,
            consent_analytics BOOLEAN NOT NULL DEFAULT TRUE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
        `);
        await client.query(`
          CREATE TABLE IF NOT EXISTS fm_maps.sessions (
            token_hash TEXT PRIMARY KEY,
            account_id UUID NOT NULL REFERENCES fm_maps.accounts(id) ON DELETE CASCADE,
            expires_at TIMESTAMPTZ NOT NULL,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
        `);
        await client.query(`
          CREATE TABLE IF NOT EXISTS fm_maps.farms (
            id UUID PRIMARY KEY,
            account_id UUID NOT NULL REFERENCES fm_maps.accounts(id) ON DELETE CASCADE,
            tenant_id UUID NOT NULL,
            name TEXT NOT NULL,
            state_name TEXT,
            district_name TEXT,
            default_field_id UUID,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
          );
        `);
        await client.query(`
          CREATE TABLE IF NOT EXISTS fm_maps.fields (
            id UUID PRIMARY KEY,
            farm_id UUID NOT NULL REFERENCES fm_maps.farms(id) ON DELETE CASCADE,
            account_id UUID NOT NULL REFERENCES fm_maps.accounts(id) ON DELETE CASCADE,
            tenant_id UUID NOT NULL,
            name TEXT NOT NULL,
            crop TEXT,
            variety TEXT,
            planting_date TEXT,
            notes TEXT,
            geom GEOMETRY(Polygon, 4326) NOT NULL,
            centroid_lon DOUBLE PRECISION NOT NULL,
            centroid_lat DOUBLE PRECISION NOT NULL,
            bbox_west DOUBLE PRECISION NOT NULL,
            bbox_south DOUBLE PRECISION NOT NULL,
            bbox_east DOUBLE PRECISION NOT NULL,
            bbox_north DOUBLE PRECISION NOT NULL,
            area_sqm DOUBLE PRECISION NOT NULL,
            area_hectares DOUBLE PRECISION NOT NULL,
            area_acres DOUBLE PRECISION NOT NULL,
            perimeter_m DOUBLE PRECISION NOT NULL,
            is_default BOOLEAN NOT NULL DEFAULT FALSE,
            created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
            CONSTRAINT fm_maps_fields_valid_geom CHECK (ST_IsValid(geom))
          );
        `);
        await client.query("CREATE INDEX IF NOT EXISTS idx_fm_maps_fields_geom ON fm_maps.fields USING GIST (geom);");
        await client.query("CREATE INDEX IF NOT EXISTS idx_fm_maps_fields_account ON fm_maps.fields (account_id, tenant_id);");

        // Seed two isolated demo/test accounts and default sample farm without duplicating existing accounts.
        const demoCred = hashPassword("kothapalli-demo-2026");
        const testerCred = hashPassword("test-farmer-2026");

        await client.query(
          `INSERT INTO fm_maps.accounts (id, email, name, tenant_id, password_hash, password_salt, consent_location, consent_analytics)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (email) DO NOTHING;`,
          [
            "aaaaaaaa-1111-4111-8111-111111111111",
            "farmer@kothapalli.demo",
            "Kothapalli Farmer (Demo)",
            "11111111-1111-4111-8111-111111111111",
            demoCred.hash,
            demoCred.salt,
            false,
            true,
          ]
        );
        await client.query(
          `INSERT INTO fm_maps.accounts (id, email, name, tenant_id, password_hash, password_salt, consent_location, consent_analytics)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
           ON CONFLICT (email) DO NOTHING;`,
          [
            "bbbbbbbb-2222-4222-8222-222222222222",
            "tester@farmmargin.local",
            "Isolated Test Farmer",
            "22222222-2222-4222-8222-222222222222",
            testerCred.hash,
            testerCred.salt,
            false,
            true,
          ]
        );

        await client.query(
          `INSERT INTO fm_maps.farms (id, account_id, tenant_id, name, state_name, district_name)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (id) DO NOTHING;`,
          [
            "f1111111-1111-4111-8111-111111111111",
            "aaaaaaaa-1111-4111-8111-111111111111",
            "11111111-1111-4111-8111-111111111111",
            "Kothapalli Sample Farm",
            "Andhra Pradesh",
            "Guntur",
          ]
        );
        await client.query(
          `INSERT INTO fm_maps.farms (id, account_id, tenant_id, name, state_name, district_name)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (id) DO NOTHING;`,
          [
            "f2222222-2222-4222-8222-222222222222",
            "bbbbbbbb-2222-4222-8222-222222222222",
            "22222222-2222-4222-8222-222222222222",
            "Tester Tenali Farm",
            "Andhra Pradesh",
            "Guntur",
          ]
        );
      } finally {
        client.release();
      }
    })().catch((err) => {
      schemaPromise = null;
      throw err;
    });
  }
  await schemaPromise;
  return pool;
}

export function resetDbCacheForTest(): void {
  schemaPromise = null;
}
