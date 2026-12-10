"""P08 preference consent lookup and retention purge (builds on 026_farm_preferences).

No table changes. `fm.consents.purpose` is open text whose closed set lives in the identity API, so
the `personalization` purpose (fields `preferences`, version 1) needs no schema change.

- `fm.personalization_consent_active(farm)`: true while the farm has a granted, unrevoked,
  unexpired `personalization` consent. Consents are owner-only under RLS, so a reader that is not
  the owner (the context builder) cannot see the row; this narrow lookup runs as the schema owner,
  like `media_consent_active`. The tenant comes from the session setting, never an argument.
  Revoking the consent flips it at once: no new preference is accepted and the stored ones are no
  longer returned. Nothing is deleted by a revoke; erasure is `fm.erase_farm_preferences`.
- `fm.purge_expired_farm_preferences(farm, default, observed)`: removes events past retention by
  the database clock, tombstone first (the delete trigger FM014 allows only recorded ids), under
  the farm's preference lock, tenant from `fm.tenant_id`. The two intervals are passed in by the
  store from the one constants source (`intelligence.graph.preferences`), so no retention number
  is repeated here. The selection never changes what `fold` returns:
    * the fold takes the latest confirmation of a key and never falls back to an older one, so
      confirmations are removed only for a key whose confirmations are ALL past retention (a
      confirmation from an OBSERVED proposal lives 90 days, any other 365, from the confirmation);
    * a proposal goes only when it is past its own retention and no confirmation that stays
      refers to it (the foreign key and the fold both need it);
    * a revoke goes after the longest retention: any confirmation it could hide has expired by then.
  Pending proposals and live values are never touched.
"""

from alembic import op

revision = "028_preference_consent"
down_revision = "027_approval_nonces"

TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"


def upgrade() -> None:
    op.execute(f"""CREATE FUNCTION fm.personalization_consent_active(p_farm uuid) RETURNS boolean
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
        SELECT EXISTS (SELECT FROM fm.consents c
        WHERE c.tenant_id={TENANT} AND c.farm_id=p_farm AND c.version=1
        AND c.purpose='personalization' AND c.revoked_at IS NULL
        AND c.expires_at>clock_timestamp() AND c.fields @> ARRAY['preferences']) $$""")
    op.execute("REVOKE ALL ON FUNCTION fm.personalization_consent_active(uuid) FROM PUBLIC")
    op.execute(
        "GRANT EXECUTE ON FUNCTION fm.personalization_consent_active(uuid) TO farmmargin_app"
    )

    op.execute(f"""CREATE FUNCTION fm.purge_expired_farm_preferences(
        p_farm uuid, p_default interval, p_observed interval)
        RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
        DECLARE
            t uuid := {TENANT};
            ts timestamptz;
            ids text[];
            n integer;
        BEGIN
            IF t IS NULL OR p_farm IS NULL OR p_default IS NULL OR p_observed IS NULL
                OR p_observed < interval '1 day' OR p_observed > p_default THEN
                RAISE EXCEPTION 'Preference purge needs a tenant scope, a farm and sane retention'
                    USING ERRCODE = 'FM022';
            END IF;
            PERFORM fm.farm_preference_lock(p_farm);
            ts := clock_timestamp();
            WITH ev AS (
                SELECT e.event_id, e.pref_key, e.kind,
                    e.recorded_at + CASE e.kind
                        WHEN 'REVOKED' THEN p_default
                        WHEN 'PROPOSED' THEN
                            CASE WHEN e.source = 'OBSERVED' THEN p_observed ELSE p_default END
                        ELSE CASE WHEN pr.source = 'OBSERVED' THEN p_observed ELSE p_default END
                    END <= ts AS expired
                FROM fm.farm_preference_events e
                LEFT JOIN fm.farm_preference_events pr ON pr.tenant_id = e.tenant_id
                    AND pr.farm_id = e.farm_id AND pr.event_id = e.proposal_id
                WHERE e.tenant_id = t AND e.farm_id = p_farm),
            dead AS (
                SELECT pref_key FROM ev WHERE kind = 'CONFIRMED'
                GROUP BY pref_key HAVING bool_and(expired)),
            doomed AS (
                SELECT x.event_id FROM ev x WHERE
                    (x.kind = 'CONFIRMED' AND x.pref_key IN (SELECT pref_key FROM dead))
                    OR (x.kind = 'REVOKED' AND x.expired)
                    OR (x.kind = 'PROPOSED' AND x.expired AND (
                        x.pref_key IN (SELECT pref_key FROM dead)
                        OR NOT EXISTS (SELECT FROM fm.farm_preference_events c
                            WHERE c.tenant_id = t AND c.farm_id = p_farm
                            AND c.kind = 'CONFIRMED' AND c.proposal_id = x.event_id))))
            SELECT coalesce(array_agg(event_id ORDER BY event_id), ARRAY[]::text[])
                INTO ids FROM doomed;
            IF cardinality(ids) = 0 THEN
                RETURN 0;
            END IF;
            INSERT INTO fm.farm_preference_erasures(tenant_id,farm_id,event_id)
                SELECT t, p_farm, unnest(ids);
            DELETE FROM fm.farm_preference_events
                WHERE tenant_id = t AND farm_id = p_farm AND event_id = ANY(ids);
            GET DIAGNOSTICS n = ROW_COUNT;
            RETURN n;
        END $$""")
    op.execute(
        "REVOKE ALL ON FUNCTION fm.purge_expired_farm_preferences(uuid,interval,interval) FROM PUBLIC"
    )
    op.execute(
        "GRANT EXECUTE ON FUNCTION fm.purge_expired_farm_preferences(uuid,interval,interval)"
        " TO farmmargin_app"
    )


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
