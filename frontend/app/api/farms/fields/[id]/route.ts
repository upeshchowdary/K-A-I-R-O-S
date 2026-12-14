import { NextResponse } from "next/server";
import { z } from "zod";
import { validateFieldPolygon } from "@/lib/maps/geometry";
import { getAuthenticatedAccount } from "@/lib/maps/server/auth";
import { ensureMapSchema } from "@/lib/maps/server/db";
import type { GeoRing, SavedField } from "@/lib/maps/types";

export const runtime = "nodejs";

const PatchFieldSchema = z.object({
  name: z.string().trim().min(1).max(100).optional(),
  crop: z.string().trim().max(80).nullable().optional(),
  variety: z.string().trim().max(80).nullable().optional(),
  plantingDate: z.string().trim().max(30).nullable().optional(),
  notes: z.string().trim().max(400).nullable().optional(),
  coordinates: z.array(z.tuple([z.number(), z.number()])).min(3).max(500).optional(),
  isDefault: z.boolean().optional(),
});

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function GET(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Invalid field ID" }, { status: 400 });

  const account = await getAuthenticatedAccount(req);
  if (!account) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const pool = await ensureMapSchema();
  const existing = await pool.query<{ account_id: string; tenant_id: string }>(
    `SELECT account_id, tenant_id FROM fm_maps.fields WHERE id = $1`,
    [id]
  );
  if (!existing.rows[0]) return NextResponse.json({ error: "Field not found" }, { status: 404 });
  if (existing.rows[0].account_id !== account.id || existing.rows[0].tenant_id !== account.tenantId) {
    return NextResponse.json({ error: "Forbidden: field belongs to another farmer account." }, { status: 403 });
  }

  const res = await pool.query(
    `SELECT fd.id, fd.farm_id, fm.name AS farm_name, fd.name, fd.crop, fd.variety, fd.planting_date, fd.notes,
            ST_AsGeoJSON(fd.geom) AS geojson, fd.centroid_lon, fd.centroid_lat,
            fd.bbox_west, fd.bbox_south, fd.bbox_east, fd.bbox_north,
            fd.area_sqm, fd.area_hectares, fd.area_acres, fd.perimeter_m,
            fd.is_default, fd.created_at, fd.updated_at
     FROM fm_maps.fields fd
     JOIN fm_maps.farms fm ON fm.id = fd.farm_id
     WHERE fd.id = $1 AND fd.account_id = $2 AND fd.tenant_id = $3`,
    [id, account.id, account.tenantId]
  );
  const r = res.rows[0];
  if (!r) return NextResponse.json({ error: "Field not found" }, { status: 404 });
  const geom = JSON.parse(r.geojson) as { coordinates: GeoRing[] };
  const field: SavedField = {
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
  return NextResponse.json({ field });
}

export async function PATCH(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Invalid field ID" }, { status: 400 });

  const account = await getAuthenticatedAccount(req);
  if (!account) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const parsed = PatchFieldSchema.safeParse(await req.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "Invalid update payload" }, { status: 400 });

  const pool = await ensureMapSchema();
  const ownerCheck = await pool.query<{ account_id: string; tenant_id: string; farm_id: string }>(
    `SELECT account_id, tenant_id, farm_id FROM fm_maps.fields WHERE id = $1`,
    [id]
  );
  if (!ownerCheck.rows[0]) return NextResponse.json({ error: "Field not found" }, { status: 404 });
  if (ownerCheck.rows[0].account_id !== account.id || ownerCheck.rows[0].tenant_id !== account.tenantId) {
    return NextResponse.json({ error: "Forbidden: cannot modify another user's field." }, { status: 403 });
  }

  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    if (parsed.data.isDefault) {
      await client.query(
        `UPDATE fm_maps.fields SET is_default = FALSE WHERE account_id = $1 AND tenant_id = $2`,
        [account.id, account.tenantId]
      );
      await client.query(
        `UPDATE fm_maps.farms SET default_field_id = $1, updated_at = NOW() WHERE id = $2`,
        [id, ownerCheck.rows[0].farm_id]
      );
    }

    if (parsed.data.coordinates) {
      const validation = validateFieldPolygon(parsed.data.coordinates);
      if (!validation.valid) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: validation.reason ?? "Invalid polygon" }, { status: 422 });
      }
      const geojsonText = JSON.stringify({ type: "Polygon", coordinates: [validation.closedRing] });
      const pgCheck = await client.query<{ valid: boolean; reason: string; area_sqm: number; perimeter_m: number }>(
        `SELECT ST_IsValid(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)) AS valid,
                ST_IsValidReason(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)) AS reason,
                ST_Area(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)::geography) AS area_sqm,
                ST_Perimeter(ST_SetSRID(ST_GeomFromGeoJSON($1), 4326)::geography) AS perimeter_m`,
        [geojsonText]
      );
      const checkRow = pgCheck.rows[0];
      if (!checkRow?.valid) {
        await client.query("ROLLBACK");
        return NextResponse.json({ error: `Invalid geometry: ${checkRow?.reason}` }, { status: 422 });
      }
      const areaSqm = Math.round(checkRow.area_sqm * 100) / 100;
      await client.query(
        `UPDATE fm_maps.fields
         SET geom = ST_SetSRID(ST_GeomFromGeoJSON($1), 4326),
             centroid_lon = $2, centroid_lat = $3,
             bbox_west = $4, bbox_south = $5, bbox_east = $6, bbox_north = $7,
             area_sqm = $8,
             area_hectares = $9,
             area_acres = $10,
             perimeter_m = $11,
             updated_at = NOW()
         WHERE id = $12 AND account_id = $13 AND tenant_id = $14`,
        [
          geojsonText,
          validation.centroid[0],
          validation.centroid[1],
          validation.bbox[0],
          validation.bbox[1],
          validation.bbox[2],
          validation.bbox[3],
          areaSqm,
          Math.round((areaSqm / 10000) * 10000) / 10000,
          Math.round((areaSqm / 4046.8564224) * 10000) / 10000,
          Math.round(checkRow.perimeter_m * 100) / 100,
          id,
          account.id,
          account.tenantId,
        ]
      );
    }

    await client.query(
      `UPDATE fm_maps.fields
       SET name = COALESCE($1, name),
           crop = CASE WHEN $2::boolean THEN $3 ELSE crop END,
           variety = CASE WHEN $4::boolean THEN $5 ELSE variety END,
           planting_date = CASE WHEN $6::boolean THEN $7 ELSE planting_date END,
           notes = CASE WHEN $8::boolean THEN $9 ELSE notes END,
           is_default = COALESCE($10, is_default),
           updated_at = NOW()
       WHERE id = $11 AND account_id = $12 AND tenant_id = $13`,
      [
        parsed.data.name ?? null,
        "crop" in parsed.data,
        parsed.data.crop ?? null,
        "variety" in parsed.data,
        parsed.data.variety ?? null,
        "plantingDate" in parsed.data,
        parsed.data.plantingDate ?? null,
        "notes" in parsed.data,
        parsed.data.notes ?? null,
        parsed.data.isDefault ?? null,
        id,
        account.id,
        account.tenantId,
      ]
    );

    const updatedRes = await client.query(
      `SELECT fd.id, fd.farm_id, fm.name AS farm_name, fd.name, fd.crop, fd.variety, fd.planting_date, fd.notes,
              ST_AsGeoJSON(fd.geom) AS geojson, fd.centroid_lon, fd.centroid_lat,
              fd.bbox_west, fd.bbox_south, fd.bbox_east, fd.bbox_north,
              fd.area_sqm, fd.area_hectares, fd.area_acres, fd.perimeter_m,
              fd.is_default, fd.created_at, fd.updated_at
       FROM fm_maps.fields fd
       JOIN fm_maps.farms fm ON fm.id = fd.farm_id
       WHERE fd.id = $1`,
      [id]
    );
    await client.query("COMMIT");
    const r = updatedRes.rows[0];
    const geom = JSON.parse(r.geojson) as { coordinates: GeoRing[] };
    return NextResponse.json({
      field: {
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
      },
    });
  } catch (err) {
    await client.query("ROLLBACK");
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Failed to update field" },
      { status: 500 }
    );
  } finally {
    client.release();
  }
}

export async function DELETE(req: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!UUID_RE.test(id)) return NextResponse.json({ error: "Invalid field ID" }, { status: 400 });

  const account = await getAuthenticatedAccount(req);
  if (!account) return NextResponse.json({ error: "Authentication required" }, { status: 401 });

  const pool = await ensureMapSchema();
  const ownerCheck = await pool.query<{ account_id: string; tenant_id: string }>(
    `SELECT account_id, tenant_id FROM fm_maps.fields WHERE id = $1`,
    [id]
  );
  if (!ownerCheck.rows[0]) return NextResponse.json({ error: "Field not found" }, { status: 404 });
  if (ownerCheck.rows[0].account_id !== account.id || ownerCheck.rows[0].tenant_id !== account.tenantId) {
    return NextResponse.json({ error: "Forbidden: cannot delete another user's field." }, { status: 403 });
  }

  await pool.query(`DELETE FROM fm_maps.fields WHERE id = $1 AND account_id = $2 AND tenant_id = $3`, [
    id,
    account.id,
    account.tenantId,
  ]);
  return NextResponse.json({ deleted: true, id });
}
