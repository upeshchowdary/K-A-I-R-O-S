"""F03 tenant price pool: farmer quotes shared for price benchmarking only under opt-in consent.

`fm.pooled_quotes` is the only path from one farm's quotes to another farm's purchase check. It
returns, for the session's tenant only, RESPONDED quotes of a product received since a time whose
farm has an active `price_benchmark` consent covering `prices` that was granted no later than the
quote was recorded (no retroactive sharing), and whose own recording consent is still active. The
contributor is an opaque key of the person who recorded the quote (the user behind the membership),
so one farmer with several farms or memberships is one contributor; farm, membership, user and
consent ids are not returned. Quotes and memberships are owner-only, so this narrow lookup runs as
the schema owner.
"""

from alembic import op

revision = "016_price_pool"
down_revision = "015_quotes"

TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"


def upgrade() -> None:
    for table in ("quotes", "memberships"):
        op.execute(f"""CREATE POLICY price_pool_lookup ON fm.{table} FOR SELECT
            TO farmmargin_owner USING (true)""")
    op.execute(f"""CREATE FUNCTION fm.pooled_quotes(p_product text, p_since timestamptz)
        RETURNS TABLE(contributor text, document jsonb, document_sha256 text)
        LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
        SELECT encode(sha256(convert_to(q.tenant_id::text||':'||m.user_id::text,'UTF8')),'hex'),
            q.document, q.document_sha256
        FROM fm.quotes q JOIN fm.memberships m
            ON m.tenant_id=q.tenant_id AND m.id=q.actor_membership_id
        WHERE q.tenant_id={TENANT} AND q.product_id=p_product AND q.status='RESPONDED'
            AND q.received_at>=p_since
            AND EXISTS (SELECT FROM fm.consents c WHERE c.tenant_id=q.tenant_id
                AND c.id=q.consent_id AND c.farm_id=q.farm_id AND c.version=1
                AND c.purpose='margin_analysis' AND 'expenses'=ANY(c.fields)
                AND c.revoked_at IS NULL AND c.expires_at>clock_timestamp())
            AND EXISTS (SELECT FROM fm.consents c WHERE c.tenant_id=q.tenant_id
                AND c.farm_id=q.farm_id AND c.version=1 AND c.purpose='price_benchmark'
                AND 'prices'=ANY(c.fields) AND c.created_at<=q.recorded_at
                AND c.revoked_at IS NULL AND c.expires_at>clock_timestamp())
        ORDER BY q.received_at DESC, q.recorded_at DESC
        LIMIT 2000 $$""")
    op.execute("REVOKE ALL ON FUNCTION fm.pooled_quotes(text,timestamptz) FROM PUBLIC")
    op.execute("GRANT EXECUTE ON FUNCTION fm.pooled_quotes(text,timestamptz) TO farmmargin_app")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
