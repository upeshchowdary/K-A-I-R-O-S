"""M05 quote price reviews: what the review score showed the farmer, append-only, owner-only.

A review is evidence of what was shown at that time (the pool changes as people opt in or out, so
it cannot be recomputed later), kept like F03's frozen quote comparisons: never updated or deleted,
visible only to the owner of the farm whose quote it reviews, bound to that farm's quote and to the
consent it was made under. The document holds counts, hashes and the farmer's own price only;
never another farm's, person's, quote's or shop's identifier.
"""

from alembic import op

revision = "022_quote_price_reviews"
down_revision = "021_media_retention"

SHA = "~ '^[0-9a-f]{64}$'"
MEMBER = "nullif(current_setting('fm.member_id',true),'')::uuid"
TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"


def upgrade() -> None:
    op.execute(f"""CREATE TABLE fm.quote_price_reviews(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        id uuid NOT NULL,
        farm_id uuid NOT NULL,
        quote_id uuid NOT NULL,
        consent_id uuid NOT NULL,
        status text NOT NULL CHECK(status IN
            ('HIGH','LOW','WITHIN','INSUFFICIENT_COHORT','NOT_SCORABLE')),
        created_at timestamptz NOT NULL,
        document jsonb NOT NULL,
        document_sha256 text NOT NULL CHECK(document_sha256 {SHA}),
        request_sha256 text NOT NULL CHECK(request_sha256 {SHA}),
        idempotency_key text NOT NULL CHECK(length(idempotency_key) BETWEEN 1 AND 128),
        actor_membership_id uuid NOT NULL,
        PRIMARY KEY(tenant_id,id),
        UNIQUE(tenant_id,idempotency_key),
        CHECK(document->>'review_id' = id::text
            AND document->>'quote_id' = quote_id::text
            AND document->>'price_basis' = 'COUNTER_TOTAL'
            AND document->'review'->>'item_id' = quote_id::text
            AND document->'review'->>'status' = status
            AND document->'review'->>'registry_status' = 'UNREGISTERED_BASELINE'),
        FOREIGN KEY(tenant_id,farm_id) REFERENCES fm.farms(tenant_id,id),
        FOREIGN KEY(tenant_id,quote_id,farm_id) REFERENCES fm.quotes(tenant_id,id,farm_id),
        FOREIGN KEY(tenant_id,consent_id) REFERENCES fm.consents(tenant_id,id),
        FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id))""")
    op.execute("""CREATE INDEX quote_price_reviews_quote
        ON fm.quote_price_reviews(tenant_id,quote_id,created_at)""")
    # fm.quotes_append_only() (015_quotes) raises for any row change.
    op.execute("""CREATE TRIGGER quote_price_reviews_append_only BEFORE UPDATE OR DELETE
        ON fm.quote_price_reviews FOR EACH ROW EXECUTE FUNCTION fm.quotes_append_only()""")
    op.execute("""CREATE TRIGGER quote_price_reviews_no_truncate BEFORE TRUNCATE
        ON fm.quote_price_reviews FOR EACH STATEMENT EXECUTE FUNCTION fm.quotes_append_only()""")
    owner = f"""EXISTS (SELECT FROM fm.farm_owners o
        WHERE o.tenant_id=quote_price_reviews.tenant_id
        AND o.farm_id=quote_price_reviews.farm_id AND o.membership_id={MEMBER})"""
    op.execute("ALTER TABLE fm.quote_price_reviews ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE fm.quote_price_reviews FORCE ROW LEVEL SECURITY")
    op.execute(f"""CREATE POLICY tenant_scope ON fm.quote_price_reviews TO farmmargin_app
        USING (tenant_id={TENANT})
        WITH CHECK (tenant_id={TENANT} AND actor_membership_id={MEMBER})""")
    op.execute(f"""CREATE POLICY visible ON fm.quote_price_reviews AS RESTRICTIVE
        TO farmmargin_app USING ({owner}) WITH CHECK ({owner})""")
    op.execute("GRANT SELECT, INSERT ON fm.quote_price_reviews TO farmmargin_app")


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
