"""PostgreSQL candidate source for the retrieval core (migration 029_knowledge_store).

This module only fetches. It decides nothing about what may be used: every row it returns is
UNTRUSTED input to `intelligence.context.retrieval.retrieve`, which re-checks tenant scope, tags,
dates, rights, authority, review, language, version currency and condition groups on its own.
The SQL below narrows the search so the twenty candidate slots are not spent on rows the core
would drop anyway (an unreviewed, expired, superseded or wrong-crop chunk); it never widens it.

- `lexical`: websearch full-text over the stored `simple` vector, ranked by `ts_rank_cd`, ties on
  chunk id so the order is stable. Only a version with a REVIEWED record that is the catalog's current one, whose
  rights are not UNKNOWN and whose effective window holds the IST as-of date, can be returned.
  Row-level security (the caller's `tenant_connection`) limits it to PUBLIC rows and the caller's
  own tenant; the tenant is never an argument. An empty or operator-only query returns nothing.
- `companions`: the other members of every condition group a candidate belongs to, so a restriction
  and its condition travel together. They are completeness only; the core never ranks them.
- `current_versions`: the catalog map the core uses to refuse a stale version.

A stored row that does not map to a valid `Chunk` raises `KnowledgeStoreError("CORRUPT_ROW")`; it
is never skipped, because a silently dropped restriction is the failure this store exists to stop.
Errors carry a short code only. Chunk text is never logged here.
"""

from __future__ import annotations

import unicodedata
from collections.abc import Callable, Sequence
from contextlib import AbstractContextManager
from decimal import Decimal, InvalidOperation
from typing import Any

from sqlalchemy import Connection, text

from farmmargin.intelligence.context.retrieval import (
    MAX_PER_LIST,
    Chunk,
    NumericFact,
    RetrievalContext,
    RetrievalError,
    ReviewStatus,
    Rights,
    Visibility,
)

Scope = Callable[[], AbstractContextManager[Connection]]
MAX_QUERY_CHARS = 500

_COLUMNS = """c.chunk_id, c.doc_id, c.version, c.body, c.language, c.page, c.section,
    c.applicability, c.condition_group_id, c.condition_group_size, c.numeric_facts,
    d.visibility, d.tenant_id, d.crops, d.stages, d.states, d.effective_from, d.expires_on,
    d.rights, d.authority, r.decision AS review_status, d.source, d.source_date"""
_FROM = """FROM fm.knowledge_chunks c
    JOIN fm.knowledge_documents d ON d.doc_id = c.doc_id AND d.version = c.version
    JOIN fm.knowledge_current cur ON cur.doc_id = c.doc_id AND cur.version = c.version
    JOIN fm.knowledge_reviews r ON r.doc_id = c.doc_id AND r.version = c.version
        AND r.decision = 'REVIEWED'"""
_USABLE = """d.rights <> 'UNKNOWN'
    AND d.effective_from <= :on AND (d.expires_on IS NULL OR d.expires_on > :on)"""

LEXICAL_SQL = text(f"""SELECT {_COLUMNS}
    {_FROM}, websearch_to_tsquery('simple', :q) AS tsq
    WHERE c.tsv @@ tsq AND {_USABLE}
      AND c.language = ANY(:langs)
      AND (CAST(:crop AS text) IS NULL OR CAST(:crop AS text) = ANY(d.crops) OR '*' = ANY(d.crops))
      AND (CAST(:stage AS text) IS NULL OR CAST(:stage AS text) = ANY(d.stages) OR '*' = ANY(d.stages))
      AND (CAST(:state AS text) IS NULL OR CAST(:state AS text) = ANY(d.states) OR '*' = ANY(d.states))
    ORDER BY ts_rank_cd(c.tsv, tsq) DESC, c.chunk_id
    LIMIT :n""")

COMPANION_SQL = text(f"""SELECT {_COLUMNS}
    {_FROM}
    JOIN unnest(CAST(:docs AS text[]), CAST(:vers AS integer[]), CAST(:groups AS text[]))
        AS want(doc_id, version, grp)
        ON want.doc_id = c.doc_id AND want.version = c.version AND want.grp = c.condition_group_id
    ORDER BY c.chunk_id""")

CURRENT_SQL = text("SELECT doc_id, version FROM fm.knowledge_current WHERE doc_id = ANY(:docs)")


class KnowledgeStoreError(RuntimeError):
    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


def _tag(value: str | None) -> str | None:
    return None if value is None else unicodedata.normalize("NFC", value).casefold()


def _facts(raw: Any) -> tuple[NumericFact, ...]:
    if not isinstance(raw, list):
        raise KnowledgeStoreError("CORRUPT_ROW")
    out: list[NumericFact] = []
    for item in raw:
        try:
            raw_value = item["value"]
            if not isinstance(raw_value, str):  # a driver reads a JSON number as a float
                raise KnowledgeStoreError("CORRUPT_ROW")
            out.append(NumericFact(str(item["name"]), Decimal(raw_value), item.get("unit")))
        except (KeyError, TypeError, InvalidOperation, RetrievalError) as exc:
            raise KnowledgeStoreError("CORRUPT_ROW") from exc
    return tuple(out)


def _chunk(row: Any) -> Chunk:
    try:
        return Chunk(
            chunk_id=row.chunk_id,
            doc_id=row.doc_id,
            version=row.version,
            visibility=Visibility(row.visibility),
            tenant_id=None if row.tenant_id is None else str(row.tenant_id),
            crops=frozenset(row.crops),
            stages=frozenset(row.stages),
            states=frozenset(row.states),
            effective_from=row.effective_from,
            expires_on=row.expires_on,
            rights=Rights(row.rights),
            authority=row.authority,
            review_status=ReviewStatus(row.review_status),
            language=row.language,
            text=row.body,
            source=row.source,
            source_date=row.source_date,
            applicability=row.applicability,
            page=row.page,
            section=row.section,
            condition_group_id=row.condition_group_id,
            condition_group_size=row.condition_group_size,
            numeric_facts=_facts(row.numeric_facts),
        )
    except (ValueError, TypeError, AttributeError) as exc:
        raise KnowledgeStoreError("CORRUPT_ROW") from exc


class KnowledgeStore:
    def __init__(self, scope: Scope) -> None:
        self._scope = scope

    def lexical(self, query: str, ctx: RetrievalContext) -> tuple[Chunk, ...]:
        q = " ".join(query.split())[:MAX_QUERY_CHARS]
        if not q:
            return ()
        params = {
            "q": q,
            "on": ctx.as_of_ist,
            "langs": sorted({x.casefold() for x in ctx.allowed_languages}),
            "crop": _tag(ctx.crop),
            "stage": _tag(ctx.stage),
            "state": _tag(ctx.state),
            "n": MAX_PER_LIST,
        }
        with self._scope() as conn:
            rows = conn.execute(LEXICAL_SQL, params).all()
        return tuple(_chunk(r) for r in rows)

    def companions(self, found: Sequence[Chunk]) -> tuple[Chunk, ...]:
        """Siblings of every condition group among `found`, minus the chunks already found.

        No date or review filter: siblings share the document, hence its window and review. A
        sibling the core excludes drops the whole group there, never a partial one here."""
        groups = sorted(
            {
                (c.doc_id, c.version, c.condition_group_id)
                for c in found
                if c.condition_group_id is not None
            }
        )
        if not groups:
            return ()
        have = {c.chunk_id for c in found}
        with self._scope() as conn:
            rows = conn.execute(
                COMPANION_SQL,
                {
                    "docs": [g[0] for g in groups],
                    "vers": [g[1] for g in groups],
                    "groups": [g[2] for g in groups],
                },
            ).all()
        return tuple(c for c in (_chunk(r) for r in rows) if c.chunk_id not in have)

    def current_versions(self, doc_ids: Sequence[str]) -> dict[str, int]:
        wanted = sorted(set(doc_ids))
        if not wanted:
            return {}
        with self._scope() as conn:
            rows = conn.execute(CURRENT_SQL, {"docs": wanted}).all()
        return {r.doc_id: r.version for r in rows}
