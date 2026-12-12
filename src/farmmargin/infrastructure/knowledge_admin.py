"""Owner and ingest operations for the knowledge store (migration 029). Synchronous, explicit.

Three steps, three different logins, so no one actor can load, review and publish its own text:

- `load_version` (ingest login): writes a PENDING version, PUBLIC only. Nothing is retrievable yet.
- `describe` (either login): the stored seal of a version, to be read by the human reviewer.
- `record_review` (owner login): records REVIEWED or REJECTED by a named reviewer for the content
  hash the reviewer SAW (`seen_sha256`). The call refuses unless that hash equals the stored seal,
  so a review can never be recorded blind or for text that changed since it was read; the database
  repeats the check against the recomputed chunk hashes.
- `publish` (owner login): moves the catalog pointer to a reviewed version. The database refuses
  an unreviewed, incomplete, expired or older version.

Errors carry a short code, never text. Reasons a human gave are not stored here; the reviewer id
and database time are the record.
"""

from __future__ import annotations

import json
import re
from dataclasses import dataclass

from sqlalchemy import Connection, text
from sqlalchemy.exc import DBAPIError

from farmmargin.domain.knowledge.manifest import ID, VersionIn

_ID = re.compile(ID)
_CODES = {
    "FM030": "IMMUTABLE",
    "FM031": "VISIBILITY_CHANGED",
    "FM032": "NOT_PUBLISHABLE",
    "FM033": "SEAL_MISMATCH",
    "42501": "FORBIDDEN",
    "23505": "ALREADY_EXISTS",
    "23514": "REJECTED_BY_SCHEMA",
}


class KnowledgeAdminError(RuntimeError):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def _code(e: DBAPIError) -> KnowledgeAdminError:
    state = getattr(e.orig, "sqlstate", None)
    return KnowledgeAdminError(_CODES.get(state or "", "DB_ERROR"))


@dataclass(frozen=True)
class Seal:
    doc_id: str
    version: int
    chunk_count: int
    stored_chunks: int
    content_sha256: str
    decision: str | None


def load_version(conn: Connection, v: VersionIn) -> Seal:
    """Insert the version and its chunks as PENDING PUBLIC text. One transaction (the caller's)."""
    try:
        conn.execute(
            text("""INSERT INTO fm.knowledge_documents(doc_id,version,visibility,tenant_id,rights,
                authority,source,source_date,effective_from,expires_on,crops,stages,states,
                chunk_count,content_sha256) VALUES (:doc,:ver,'PUBLIC',NULL,:rights,:auth,:src,
                :sdate,:eff,:exp,:crops,:stages,:states,:n,:seal)"""),
            {
                "doc": v.doc_id,
                "ver": v.version,
                "rights": v.rights,
                "auth": v.authority,
                "src": v.source,
                "sdate": v.source_date,
                "eff": v.effective_from,
                "exp": v.expires_on,
                "crops": list(v.crops),
                "stages": list(v.stages),
                "states": list(v.states),
                "n": v.chunk_count,
                "seal": v.content_sha256,
            },
        )
        for ordinal, c in enumerate(v.chunks):
            facts = [f.model_dump(mode="json", exclude_none=True) for f in c.numeric_facts]
            conn.execute(
                text("""INSERT INTO fm.knowledge_chunks(chunk_id,doc_id,version,ordinal,language,
                    body,body_sha256,page,section,applicability,condition_group_id,
                    condition_group_size,numeric_facts) VALUES (:cid,:doc,:ver,:ord,:lang,:body,
                    :sha,:page,:sec,:app,:grp,:size,CAST(:facts AS jsonb))"""),
                {
                    "cid": c.chunk_id,
                    "doc": v.doc_id,
                    "ver": v.version,
                    "ord": ordinal,
                    "lang": c.language,
                    "body": c.text,
                    "sha": c.text_sha256,
                    "page": c.page,
                    "sec": c.section,
                    "app": c.applicability,
                    "grp": c.condition_group,
                    "size": c.condition_group_size,
                    "facts": json.dumps(facts),
                },
            )
    except DBAPIError as e:
        raise _code(e) from None
    return describe(conn, v.doc_id, v.version)


def describe(conn: Connection, doc_id: str, version: int) -> Seal:
    row = conn.execute(
        text("""SELECT d.doc_id, d.version, d.chunk_count, d.content_sha256,
            (SELECT count(*) FROM fm.knowledge_chunks c
                WHERE c.doc_id = d.doc_id AND c.version = d.version) AS stored,
            (SELECT r.decision FROM fm.knowledge_reviews r
                WHERE r.doc_id = d.doc_id AND r.version = d.version) AS decision
            FROM fm.knowledge_documents d WHERE d.doc_id = :d AND d.version = :v"""),
        {"d": doc_id, "v": version},
    ).first()
    if row is None:
        raise KnowledgeAdminError("NOT_FOUND")
    return Seal(
        row.doc_id, row.version, row.chunk_count, row.stored, row.content_sha256, row.decision
    )


def record_review(
    conn: Connection,
    doc_id: str,
    version: int,
    *,
    decision: str,
    reviewer: str,
    seen_sha256: str,
) -> Seal:
    if decision not in {"REVIEWED", "REJECTED"} or not _ID.match(reviewer):
        raise KnowledgeAdminError("BAD_INPUT")
    seal = describe(conn, doc_id, version)
    if seen_sha256 != seal.content_sha256:
        raise KnowledgeAdminError("SEAL_MISMATCH")
    try:
        conn.execute(
            text("""INSERT INTO fm.knowledge_reviews(doc_id,version,decision,reviewed_by,
                content_sha256) VALUES (:d,:v,:x,:who,:h)"""),
            {"d": doc_id, "v": version, "x": decision, "who": reviewer, "h": seen_sha256},
        )
    except DBAPIError as e:
        raise _code(e) from None
    return describe(conn, doc_id, version)


def publish(conn: Connection, doc_id: str, version: int) -> None:
    try:
        conn.execute(
            text("""INSERT INTO fm.knowledge_current(doc_id,version) VALUES (:d,:v)
                ON CONFLICT (doc_id) DO UPDATE SET version = excluded.version, set_at = clock_timestamp()"""),
            {"d": doc_id, "v": version},
        )
    except DBAPIError as e:
        raise _code(e) from None
