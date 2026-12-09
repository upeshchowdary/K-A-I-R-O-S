"""F03-T02 OCR drafts of farm receipts and labels, farmer confirmations, confirmed invoice keys.

- `fm.ocr_drafts`: what the server's OCR read from one ACCEPTED stored RECEIPT/PRODUCT_LABEL image
  (one draft per image record), bound to that record's farm, consent and kind. Visible to the farm
  owner only and only while the image's `farm_media` consent is active (as the image itself).
- `fm.ocr_draft_confirmations`: farmer changes per field, numbered 1, 2, ... per draft; nothing is
  appended after a CONFIRMED one. Same visibility as the draft.
- `fm.ocr_receipt_invoices`: one row per confirmed receipt with an invoice number, keyed by the
  hash of the normalized supplier and invoice number, unique per farm: the same bill cannot be
  confirmed twice. Owner-only; it holds a hash and ids only and stays after a consent lapses so a
  later re-upload of the same bill is still recognised.
All three are append-only (no update, delete or truncate).
"""

from alembic import op

revision = "023_ocr_drafts"
down_revision = "022_quote_price_reviews"

SHA = "~ '^[0-9a-f]{64}$'"
MEMBER = "nullif(current_setting('fm.member_id',true),'')::uuid"
TENANT = "nullif(current_setting('fm.tenant_id',true),'')::uuid"
IDEM = "text NOT NULL CHECK(length(idempotency_key) BETWEEN 1 AND 128)"


def _secure(table: str, *, consent_live: bool) -> None:
    owner = f"""EXISTS (SELECT FROM fm.farm_owners o WHERE o.tenant_id={table}.tenant_id
        AND o.farm_id={table}.farm_id AND o.membership_id={MEMBER})"""
    op.execute(f"""CREATE TRIGGER {table}_append_only BEFORE UPDATE OR DELETE
        ON fm.{table} FOR EACH ROW EXECUTE FUNCTION fm.ocr_drafts_append_only()""")
    op.execute(f"""CREATE TRIGGER {table}_no_truncate BEFORE TRUNCATE
        ON fm.{table} FOR EACH STATEMENT EXECUTE FUNCTION fm.ocr_drafts_append_only()""")
    op.execute(f"ALTER TABLE fm.{table} ENABLE ROW LEVEL SECURITY")
    op.execute(f"ALTER TABLE fm.{table} FORCE ROW LEVEL SECURITY")
    op.execute(f"""CREATE POLICY tenant_scope ON fm.{table} TO farmmargin_app
        USING (tenant_id={TENANT})
        WITH CHECK (tenant_id={TENANT} AND actor_membership_id={MEMBER})""")
    op.execute(f"""CREATE POLICY owner_only ON fm.{table} AS RESTRICTIVE
        TO farmmargin_app USING ({owner}) WITH CHECK ({owner})""")
    if consent_live:
        consent = f"fm.media_consent_active({table}.tenant_id,{table}.consent_id,{table}.farm_id)"
        op.execute(f"""CREATE POLICY consent_live ON fm.{table} AS RESTRICTIVE
            TO farmmargin_app USING ({consent}) WITH CHECK ({consent})""")
    op.execute(f"GRANT SELECT, INSERT ON fm.{table} TO farmmargin_app")


def upgrade() -> None:
    # A draft names its image record together with that record's farm, consent and kind.
    op.execute("""ALTER TABLE fm.farm_media ADD CONSTRAINT farm_media_draft_target
        UNIQUE(tenant_id,id,farm_id,consent_id,kind)""")
    op.execute("""CREATE FUNCTION fm.ocr_drafts_append_only() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            RAISE EXCEPTION 'OCR drafts, confirmations and invoice keys are append-only';
        END $$""")

    op.execute(f"""CREATE TABLE fm.ocr_drafts(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        id uuid NOT NULL,
        farm_id uuid NOT NULL,
        media_id uuid NOT NULL,
        consent_id uuid NOT NULL,
        document_type text NOT NULL CHECK(document_type IN ('RECEIPT','PRODUCT_LABEL')),
        stored_sha256 text NOT NULL CHECK(stored_sha256 {SHA}),
        ocr_result_sha256 text NOT NULL CHECK(ocr_result_sha256 {SHA}),
        created_at timestamptz NOT NULL,
        document jsonb NOT NULL,
        document_sha256 text NOT NULL CHECK(document_sha256 {SHA}),
        request_sha256 text NOT NULL CHECK(request_sha256 {SHA}),
        idempotency_key {IDEM},
        actor_membership_id uuid NOT NULL,
        PRIMARY KEY(tenant_id,id),
        UNIQUE(tenant_id,idempotency_key),
        UNIQUE(tenant_id,media_id),
        UNIQUE(tenant_id,id,farm_id),
        UNIQUE(tenant_id,id,farm_id,consent_id),
        CHECK(document->>'draft_id' = id::text AND document->>'farm_id' = farm_id::text
            AND document->>'media_id' = media_id::text
            AND document->>'document_type' = document_type
            AND document->'document'->>'document_type' = document_type
            AND document->'provenance'->>'source_sha256' = stored_sha256
            AND document->'provenance'->>'ocr_result_sha256' = ocr_result_sha256
            AND document->>'verified' = 'false'),
        FOREIGN KEY(tenant_id,media_id,farm_id,consent_id,document_type)
            REFERENCES fm.farm_media(tenant_id,id,farm_id,consent_id,kind),
        FOREIGN KEY(tenant_id,consent_id) REFERENCES fm.consents(tenant_id,id),
        FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id))""")
    op.execute("CREATE INDEX ocr_drafts_image ON fm.ocr_drafts(tenant_id,farm_id,stored_sha256)")
    _secure("ocr_drafts", consent_live=True)

    op.execute(f"""CREATE TABLE fm.ocr_draft_confirmations(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        id uuid NOT NULL,
        draft_id uuid NOT NULL,
        farm_id uuid NOT NULL,
        consent_id uuid NOT NULL,
        sequence integer NOT NULL CHECK(sequence >= 1),
        status_after text NOT NULL CHECK(status_after IN
            ('DRAFT','CONFIRMED','DUPLICATE_INVOICE')),
        created_at timestamptz NOT NULL,
        document jsonb NOT NULL,
        document_sha256 text NOT NULL CHECK(document_sha256 {SHA}),
        request_sha256 text NOT NULL CHECK(request_sha256 {SHA}),
        idempotency_key {IDEM},
        actor_membership_id uuid NOT NULL,
        PRIMARY KEY(tenant_id,id),
        UNIQUE(tenant_id,idempotency_key),
        UNIQUE(tenant_id,draft_id,sequence),
        CHECK(document->>'confirmation_id' = id::text AND document->>'draft_id' = draft_id::text
            AND document->>'sequence' = sequence::text
            AND document->>'status_after' = status_after),
        FOREIGN KEY(tenant_id,draft_id,farm_id,consent_id)
            REFERENCES fm.ocr_drafts(tenant_id,id,farm_id,consent_id),
        FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id))""")
    # Numbered without gaps, and closed once CONFIRMED (a confirmed bill cannot be changed).
    op.execute("""CREATE FUNCTION fm.ocr_confirmation_order() RETURNS trigger
        LANGUAGE plpgsql AS $$
        BEGIN
            IF NEW.sequence > 1 AND NOT EXISTS (SELECT FROM fm.ocr_draft_confirmations c
                WHERE c.tenant_id=NEW.tenant_id AND c.draft_id=NEW.draft_id
                AND c.sequence=NEW.sequence-1) THEN
                RAISE EXCEPTION 'OCR confirmations are numbered without gaps';
            END IF;
            IF EXISTS (SELECT FROM fm.ocr_draft_confirmations c
                WHERE c.tenant_id=NEW.tenant_id AND c.draft_id=NEW.draft_id
                AND c.status_after='CONFIRMED') THEN
                RAISE EXCEPTION 'A confirmed OCR draft is closed';
            END IF;
            RETURN NEW;
        END $$""")
    op.execute("""CREATE TRIGGER ocr_confirmation_order BEFORE INSERT
        ON fm.ocr_draft_confirmations FOR EACH ROW
        EXECUTE FUNCTION fm.ocr_confirmation_order()""")
    _secure("ocr_draft_confirmations", consent_live=True)

    op.execute(f"""CREATE TABLE fm.ocr_receipt_invoices(
        tenant_id uuid NOT NULL REFERENCES fm.tenants(id),
        farm_id uuid NOT NULL,
        invoice_key_sha256 text NOT NULL CHECK(invoice_key_sha256 {SHA}),
        draft_id uuid NOT NULL,
        confirmation_id uuid NOT NULL,
        created_at timestamptz NOT NULL,
        actor_membership_id uuid NOT NULL,
        PRIMARY KEY(tenant_id,farm_id,invoice_key_sha256),
        UNIQUE(tenant_id,draft_id),
        FOREIGN KEY(tenant_id,draft_id,farm_id) REFERENCES fm.ocr_drafts(tenant_id,id,farm_id),
        FOREIGN KEY(tenant_id,confirmation_id)
            REFERENCES fm.ocr_draft_confirmations(tenant_id,id),
        FOREIGN KEY(tenant_id,actor_membership_id) REFERENCES fm.memberships(tenant_id,id))""")
    _secure("ocr_receipt_invoices", consent_live=False)


def downgrade() -> None:
    raise RuntimeError("Restore the reviewed pre-upgrade backup into a separate database.")
