"""Typed point-in-time P03 projections across weather, forecasts, soil, crop stats, EO, and disasters.

Reads strictly from `fm.source_records_as_of(p_source, p_as_of)` so `available_at <= p_as_of`
is enforced for leakage-free historical backtesting. Zero copies, zero drift, non-breaking on
`007_source_ingestion` and `008_market_projections`.
"""

from alembic import op

revision = "009_p03_projections"
down_revision = "008_market_projections"

_FROM = """FROM fm.source_records_as_of(p_source, p_as_of) s
    CROSS JOIN LATERAL (SELECT s.record->'values' AS v, s.record->'missing' AS m) x"""

_FUNCTIONS: tuple[tuple[str, str, str], ...] = (
    (
        "weather_observations_as_of",
        """point_id text, valid_date date, variable_id text, value numeric, unit text,
           product_class text, aggregation text, time_convention text, resolution text,
           product_variant text, revision integer, available_at timestamptz, partition_id uuid""",
        f"""SELECT v->>'point_id', (v->>'valid_date')::date, v->>'variable_id',
                   (v->>'value')::numeric, v->>'unit', v->>'product_class',
                   v->>'aggregation', v->>'time_convention', v->>'resolution',
                   v->>'product_variant', s.revision, s.available_at, s.partition_id
              {_FROM}
             WHERE v ? 'variable_id' AND v ? 'valid_date' AND NOT (v ? 'init_time')""",
    ),
    (
        "weather_forecasts_as_of",
        """point_id text, model text, model_version text, resolution text,
           init_time timestamptz, valid_start timestamptz, valid_end timestamptz,
           variable_id text, value numeric, unit text, revision integer,
           available_at timestamptz, partition_id uuid""",
        f"""SELECT v->>'point_id', v->>'model', v->>'model_version', v->>'resolution',
                   (v->>'init_time')::timestamptz, (v->>'valid_start')::timestamptz,
                   (v->>'valid_end')::timestamptz, v->>'variable_id',
                   (v->>'value')::numeric, v->>'unit', s.revision,
                   s.available_at, s.partition_id
              {_FROM}
             WHERE v ? 'init_time' AND v ? 'variable_id'""",
    ),
    (
        "soil_priors_as_of",
        """point_id text, product text, spatial_support text, variable_id text,
           depth_top_cm integer, depth_bottom_cm integer, q05 numeric, q50 numeric,
           q95 numeric, mean numeric, uncertainty_index_raw numeric, unit text,
           evidence_class text, revision integer, available_at timestamptz, partition_id uuid""",
        f"""SELECT v->>'point_id', v->>'product', v->>'spatial_support', v->>'variable_id',
                   (v->>'depth_top_cm')::integer, (v->>'depth_bottom_cm')::integer,
                   (v->>'q05')::numeric, (v->>'q50')::numeric, (v->>'q95')::numeric,
                   (v->>'mean')::numeric, (v->>'uncertainty_index_raw')::numeric, v->>'unit',
                   v->>'evidence_class', s.revision, s.available_at, s.partition_id
              {_FROM}
             WHERE v ? 'depth_top_cm' AND v ? 'variable_id'""",
    ),
    (
        "regional_crop_stats_as_of",
        """state_name text, district_name text, crop_year text, season text, crop text,
           area_ha numeric, production_tonnes numeric, yield_t_ha numeric,
           product_class text, spatial_support text, revision integer,
           available_at timestamptz, partition_id uuid""",
        f"""SELECT v->>'state_name', v->>'district_name', v->>'crop_year', v->>'season',
                   v->>'crop', (v->>'area_ha')::numeric, (v->>'production_tonnes')::numeric,
                   (v->>'yield_t_ha')::numeric, v->>'product_class', v->>'spatial_support',
                   s.revision, s.available_at, s.partition_id
              {_FROM}
             WHERE v ? 'crop_year' AND v ? 'season'""",
    ),
    (
        "satellite_scenes_as_of",
        """aoi_id text, collection text, scene_id text, acquisition_time timestamptz,
           cloud_cover_pct numeric, clear_pixel_fraction numeric, ndvi_mean numeric,
           ndwi_mean numeric, evi_mean numeric, vh_vv_ratio_db numeric, crs text,
           resolution_m numeric, asset_uri text, provider text, revision integer,
           available_at timestamptz, partition_id uuid""",
        f"""SELECT v->>'aoi_id', v->>'collection', v->>'scene_id',
                   (v->>'acquisition_time')::timestamptz, (v->>'cloud_cover_pct')::numeric,
                   (v->>'clear_pixel_fraction')::numeric, (v->>'ndvi_mean')::numeric,
                   (v->>'ndwi_mean')::numeric, (v->>'evi_mean')::numeric,
                   (v->>'vh_vv_ratio_db')::numeric, v->>'crs', (v->>'resolution_m')::numeric,
                   v->>'asset_uri', v->>'provider', s.revision, s.available_at, s.partition_id
              {_FROM}
             WHERE v ? 'scene_id' AND v ? 'collection'""",
    ),
    (
        "disaster_events_as_of",
        """event_type text, event_id text, episode_id text, alert_level text,
           from_date timestamptz, to_date timestamptz, modified_at timestamptz,
           severity_value numeric, severity_unit text, country text,
           centroid_lat numeric, centroid_lon numeric, name text,
           is_official_government_warning boolean, revision integer,
           available_at timestamptz, partition_id uuid""",
        f"""SELECT v->>'event_type', v->>'event_id', v->>'episode_id', v->>'alert_level',
                   (v->>'from_date')::timestamptz, (v->>'to_date')::timestamptz,
                   (v->>'modified_at')::timestamptz, (v->>'severity_value')::numeric,
                   v->>'severity_unit', v->>'country', (v->>'centroid_lat')::numeric,
                   (v->>'centroid_lon')::numeric, v->>'name',
                   (v->>'is_official_government_warning')::boolean,
                   s.revision, s.available_at, s.partition_id
              {_FROM}
             WHERE v ? 'event_id' AND v ? 'alert_level'""",
    ),
)


def upgrade() -> None:
    for name, cols, query in _FUNCTIONS:
        op.execute(
            f"""CREATE FUNCTION fm.{name}(p_source text, p_as_of timestamptz)
                RETURNS TABLE({cols})
                LANGUAGE sql STABLE SET search_path=pg_catalog AS $$ {query} $$"""
        )
        op.execute(f"REVOKE ALL ON FUNCTION fm.{name}(text,timestamptz) FROM PUBLIC")
        for role in ("farmmargin_app", "farmmargin_ingest"):
            op.execute(f"GRANT EXECUTE ON FUNCTION fm.{name}(text,timestamptz) TO {role}")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
