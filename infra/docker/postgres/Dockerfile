# Pinned PostgreSQL 16 (Debian Bookworm) with PostGIS 3 and pgvector from official PGDG apt repo.
# Digest verified against Docker Hub library/postgres tag 16.16-bookworm on 2026-12-05.
FROM postgres:16.16-bookworm@sha256:cd0e9518bda5f2ea667ff84d22795d089720c883f288e215d97ce57437e8ef37

ENV DEBIAN_FRONTEND=noninteractive

RUN apt-get update \
    && apt-get install -y --no-install-recommends \
        postgresql-16-postgis-3 \
        postgresql-16-pgvector \
    && rm -rf /var/lib/apt/lists/*

USER postgres
