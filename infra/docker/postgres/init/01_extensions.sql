-- Local foundation bootstrap only: enables required PostGIS and pgvector extensions.
-- Does NOT create domain tables, tenant roles, or RLS policies (reserved for Codex P02).
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS vector;
