import { randomUUID } from "node:crypto";
import { NextResponse } from "next/server";
import { z } from "zod";
import { validateFieldPolygon } from "@/lib/maps/geometry";
import { getAuthenticatedAccount } from "@/lib/maps/server/auth";
import { ensureMapSchema } from "@/lib/maps/server/db";
import type { GeoRing, SavedFarm, SavedField } from "@/lib/maps/types";

export const runtime = "nodejs";

interface FieldRow {
  id: string;
  farm_id: string;
  farm_name: string;
  name: string;
  crop: string | null;
  variety: string | null;
  planting_date: string | null;
  notes: string | null;
  geojson: string;
  centroid_lon: number;
  centroid_lat: number;
  bbox_west: number;
  bbox_south: number;
  bbox_east: number;
  bbox_north: number;
  area_sqm: number;
  area_hectares: number;
  area_acres: number;
  perimeter_m: number;
  is_default: boolean;
  created_at: Date;
  updated_at: Date;
}

function mapFieldRow(r: FieldRow): SavedField {
  const geom = JSON.parse(r.geojson) as { coordinates: GeoRing[] };
  return {
    id: r.id,
    farmId: r.farm_id,
    farmName: r.farm_name,
    name: r.name,
    crop: r.crop,
    variety: r.variety,
    plantingDate: r.planting_date,
    notes: r.notes,
    ring: geom.coordinates[0] ?? [],
    centroid: [r.centroid_lon, r.centroid_lat],
    bbox: [r.bbox_west, r.bbox_south, r.bbox_east, r.bbox_north],
    areaSqm: r.area_sqm,
    areaHectares: r.area_hectares,
    areaAcres: r.area_acres,
    perimeterM: r.perimeter_m,
    isDefault: r.is_default,
    createdAt: r.created_at.toISOString(),
    updatedAt: r.updated_at.toISOString(),
  };
}

export async function GET(req: Request) {
  try {
    const account = await getAuthenticatedAccount(req);
    if (!account) {
      return NextResponse.json(
        { authenticated: false, farms: [], fields: [], message: "Sign in to load or save persistent farm fields." },
        { status: 401 }
      );
    }

    const pool = await ensureMapSchema();
    const farmsRes = await pool.query<{
      id: string;
      name: string;
      state_name: string | null;
      district_name: string | null;
      default_field_id: string | null;
      created_at: Date;
      updated_at: Date;
    }>(
      `SELECT id, name, state_name, district_name, default_field_id, created_at, updated_at
       FROM fm_maps.farms
       WHERE account_id = $1 AND tenant_id = $2
       ORDER BY created_at ASC`,
      [account.id, account.tenantId]
    );

    const fieldsRes = await pool.query<FieldRow>(
      `SELECT fd.id, fd.farm_id, fm.name AS farm_name, fd.name, fd.crop, fd.variety, fd.planting_date, fd.notes,
              ST_AsGeoJSON(fd.geom) AS geojson,
              fd.centroid_lon, fd.centroid_lat,
              fd.bbox_west, fd.bbox_south, fd.bbox_east, fd.bbox_north,
              fd.area_sqm, fd.area_hectares, fd.area_acres, fd.perimeter_m,
              fd.is_default, fd.created_at, fd.updated_at
       FROM fm_maps.fields fd
       JOIN fm_maps.farms fm ON fm.id = fd.farm_id
       WHERE fd.account_id = $1 AND fd.tenant_id = $2
       ORDER BY fd.is_default DESC, fd.created_at DESC`,
      [account.id, account.tenantId]
    );

    const farms: SavedFarm[] = farmsRes.rows.map((f) => ({
      id: f.id,
      name: f.name,
      stateName: f.state_name,
      districtName: f.district_name,
      defaultFieldId: f.default_field_id,
      createdAt: f.created_at.toISOString(),
      updatedAt: f.updated_at.toISOString(),
    }));

    return NextResponse.json(
      {
        authenticated: true,
        accountId: account.id,
        farms,
        fields: fieldsRes.rows.map(mapFieldRow),
      },
      { headers: { "cache-control": "no-store" } }
    );
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Database error" },
      { status: 500 }
    );
  }
}

const CreateFieldSchema = z.object({
  farmId: z.string().uuid().optional(),
  farmName: z.string().trim().min(2).max(100).optional(),
  stateName: z.string().trim().max(80).nullable().optional(),
  districtName: z.string().trim().max(80).nullable().optional(),
  name: z.string().trim().min(1).max(100),
  crop: z.string().trim().max(80).nullable().optional(),
  variety: z.string().trim().max(80).nullable().optional(),
  plantingDate: z.string().trim().max(30).nullable().optional(),
  notes: z.string().trim().max(400).nullable().optional(),
  coordinates: z.array(z.tuple([z.number(), z.number()])).min(3).max(500),
  isDefault: z.boolean().optional(),
});

export async function POST(req: Request) {
  try {
    const account = await getAuthenticatedAccount(req);
    if (!account) {
      return NextResponse.json({ error: "Authentication required to save fields." }, { status: 401 });
    }

    const parsed = CreateFieldSchema.safeParse(await req.json().catch(() => null));
    if (!parsed.success) {
      return NextResponse.json({ error: "Invalid field payload", issues: parsed.error.issues }, { status: 400 });
    }

    const validation = validateFieldPolygon(parsed.data.coordinates);
    if (!validation.valid) {
      return NextResponse.json({ error: validation.reason ?? "Invalid polygon geometry" }, { status: 422 });
    }

    const pool = await ensureMapSchema();
    const client = await pool.connect();
    try {
      await client.query("BEGIN");

      let farmId = parsed.data.farmId ?? "";
      let farmName = parsed.data.farmName ?? "";

      if (farmId) {
        const ownedFarm = await client.query<{ id: string; name: string }>(
          `SELECT id, name FROM fm_maps.farms WHERE id = $1 AND account_id = $2 AND tenant_id = $3`,
          [farmId, account.id, account.tenantId]
        );
        if (!ownedFarm.rows[0]) {
          await client.query("ROLLBACK");
          return NextResponse.json({ error: "Farm not found or access denied." }, { status: 403 });
        }
        farmName = ownedFarm.rows[0].name;
      } else if (farmName) {
        farmId = randomUUID();
        await client.query(
          `INSERT INTO fm_maps.farms (id, account_id, tenant_id, name, state_name, district_name)
           VALUES ($1, $2, $3, $4, $5, $6)`,
          [farmId, account.id, account.tenantId, farmName, parsed.data.stateName ?? null, parsed.data.districtName ?? null]
        );
      } else {
        const firstFarm = await client.query<{ id: string; name: string }>(
          `SELECT id, name FROM fm_maps.farms WHERE account_id = $1 AND tenant_id = $2 ORDER BY created_at ASC LIMIT 1`,
          [account.id, account.tenantId]
        );
        if (firstFarm.rows[0]) {
          farmId = firstFarm.rows[0].id;
          farmName = firstFarm.rows[0].name;
        } else {
          farmId = randomUUID();
          farmName = `${account.name}'s Farm`;
          await client.query(
            `INSERT INTO fm_maps.farms (id, account_id, tenant_id, name) VALUES ($1, $2, $3, $4)`,
            [farmId, account.id, account.tenantId, farmName]
          );
        }
      }

      const geojsonText = JSON.stringify({
        type: "Polygon",
        coordinates: [validation.closedRing],
      });

      const validity = await client.query<{ valid: boolean; reason: string; area_sqm: number; perimeter_m: number }>(
        `SELECT ST_IsValid(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)) AS valid,
                ST_IsValidReason(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)) AS reason,
                ST_Area(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)::geography) AS area_sqm,
                ST_Perimeter(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)::geography) AS perimeter_m`,
        [geojsonText]
      );
      const pgCheck = validity.rows[0];
      if (!pgCheck?.valid || !Number.isFinite(pgCheck.area_sqm) || pgCheck.area_sqm < 25) {
        await client.query("ROLLBACK");
        return NextResponse.json(
          { error: `Invalid polygon geometry: ${pgCheck?.reason ?? "rejected by PostGIS"}` },
          { status: 422 }
        );
      }

      const fieldId = randomUUID();
      if (parsed.data.isDefault) {
        await client.query(
          `UPDATE fm_maps.fields SET is_default = FALSE WHERE account_id = $1 AND tenant_id = $2`,
          [account.id, account.tenantId]
        );
      }

      const areaSqm = Math.round(pgCheck.area_sqm * 100) / 100;
      const areaHectares = Math.round((areaSqm / 10000) * 10000) / 10000;
      const areaAcres = Math.round((areaSqm / 4046.8564224) * 10000) / 10000;
      const perimeterM = Math.round(pgCheck.perimeter_m * 100) / 100;

      const inserted = await client.query<FieldRow>(
        `INSERT INTO fm_maps.fields (
           id, farm_id, account_id, tenant_id, name, crop, variety, planting_date, notes,
           geom, centroid_lon, centroid_lat, bbox_west, bbox_south, bbox_east, bbox_north,
           area_sqm, area_hectares, area_acres, perimeter_m, is_default
         )
         VALUES (
           $1, $2, $3, $4, $5, $6, $7, $8, $9,
           ST_SetSRID(ST_GeomFromGeoJSON($10), 4326),
           $11, $12, $13, $14, $15, $16, $17, $18, $19, $20, $21
         )
         RETURNING id, farm_id, $22::text AS farm_name, name, crop, variety, planting_date, notes,
                   ST_AsGeoJSON(geom) AS geojson, centroid_lon, centroid_lat,
                   bbox_west, bbox_south, bbox_east, bbox_north,
                   area_sqm, area_hectares, area_acres, perimeter_m, is_default, created_at, updated_at`,
        [
          fieldId,
          farmId,
          account.id,
          account.tenantId,
          parsed.data.name,
          parsed.data.crop ?? null,
          parsed.data.variety ?? null,
          parsed.data.plantingDate ?? null,
          parsed.data.notes ?? null,
          geojsonText,
          validation.centroid[0],
          validation.centroid[1],
          validation.bbox[0],
          validation.bbox[1],
          validation.bbox[2],
          validation.bbox[3],
          areaSqm,
          areaHectares,
          areaAcres,
          perimeterM,
          Boolean(parsed.data.isDefault),
          farmName,
        ]
      );

      if (parsed.data.isDefault) {
        await client.query(`UPDATE fm_maps.farms SET default_field_id = $1, updated_at = NOW() WHERE id = $2`, [fieldId, farmId]);
      }

      await client.query("COMMIT");
      return NextResponse.json({ field: mapFieldRow(inserted.rows[0]!) }, { status: 201 });
    } catch (err) {
      await client.query("ROLLBACK");
      throw err;
    } finally {
      client.release();
    }
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to save field" },
      { status: 500 }
    );
  }
}
