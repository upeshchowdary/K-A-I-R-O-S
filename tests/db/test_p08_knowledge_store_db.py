"""Reviewed-evidence storage against real PostgreSQL (SYNTHETIC text and ids only).

Runs as the restricted `farmmargin_app` and `farmmargin_ingest` logins; the superuser only seeds
and proves that the triggers bind every role. Fails (never skips) if the fm schema or roles exist.
"""

from __future__ import annotations

import hashlib
from collections.abc import Iterator
from datetime import UTC, date, datetime
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Engine, create_engine, event, text
from sqlalchemy.engine.interfaces import DBAPIConnection
from sqlalchemy.exc import DBAPIError
from sqlalchemy.pool import ConnectionPoolEntry, NullPool

from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.knowledge_store import KnowledgeStore
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.infrastructure.nonce_ledger import tenant_connection
from farmmargin.intelligence.context.retrieval import (
    RetrievalContext,
    RetrievalPolicy,
    RetrievalStatus,
    retrieve,
)

pytestmark = [pytest.mark.db, pytest.mark.integration]
ROLES = ("farmmargin_app", "farmmargin_owner", "farmmargin_ingest")
NOW = datetime(2026, 12, 12, 6, 0, tzinfo=UTC)  # 11:30 IST, 12 Dec
AUTH = "sample-authority"


class Env:
    def __init__(self, admin: Engine, app: Engine, ingest: Engine, a: UUID, b: UUID) -> None:
        self.admin, self.app, self.ingest, self.a, self.b = admin, app, ingest, a, b

    def store(self, tenant: UUID) -> KnowledgeStore:
        return KnowledgeStore(tenant_connection(self.app, tenant))

    def ctx(self, tenant: UUID, **kw: Any) -> RetrievalContext:
        return RetrievalContext(
            tenant_id=str(tenant),
            as_of=NOW,
            locale="en",
            allowed_languages=frozenset({"en"}),
            **kw,
        )

    def doc(self, doc_id: str, version: int = 1, **kw: Any) -> None:
        row: dict[str, Any] = {
            "doc_id": doc_id,
            "version": version,
            "visibility": "PUBLIC",
            "tenant_id": None,
            "rights": "OFFICIAL_PUBLIC",
            "authority": AUTH,
            "source": "SYNTHETIC source",
            "source_date": date(2026, 1, 1),
            "effective_from": date(2026, 1, 1),
            "expires_on": None,
            "crops": ["paddy"],
            "stages": ["*"],
            "states": ["*"],
            "review_status": "REVIEWED",
            "reviewed_by": "reviewer1",
            "reviewed_at": NOW,
        }
        row.update(kw)
        if row["review_status"] != "REVIEWED":
            row["reviewed_by"] = row["reviewed_at"] = None
        with self.admin.begin() as c:
            c.execute(
                text("""INSERT INTO fm.knowledge_documents(doc_id,version,visibility,tenant_id,
                rights,authority,source,source_date,effective_from,expires_on,crops,stages,states,
                review_status,reviewed_by,reviewed_at) VALUES (:doc_id,:version,:visibility,
                :tenant_id,:rights,:authority,:source,:source_date,:effective_from,:expires_on,
                :crops,:stages,:states,:review_status,:reviewed_by,:reviewed_at)"""),
                row,
            )

    def chunk(self, cid: str, doc_id: str, body: str, version: int = 1, **kw: Any) -> None:
        row: dict[str, Any] = {
            "cid": cid,
            "doc": doc_id,
            "ver": version,
            "ord": kw.pop("ordinal", 0),
            "body": body,
            "sha": hashlib.sha256(body.encode()).hexdigest(),
            "grp": kw.pop("grp", None),
            "size": kw.pop("size", None),
            "facts": kw.pop("facts", "[]"),
        }
        with self.admin.begin() as c:
            c.execute(
                text("""INSERT INTO fm.knowledge_chunks(chunk_id,doc_id,version,ordinal,language,
                body,body_sha256,applicability,condition_group_id,condition_group_size,
                numeric_facts) VALUES (:cid,:doc,:ver,:ord,'en',:body,:sha,'SYNTHETIC scope',
                :grp,:size,CAST(:facts AS jsonb))"""),
                row,
            )

    def current(self, doc_id: str, version: int) -> None:
        with self.admin.begin() as c:
            c.execute(
                text(
                    "INSERT INTO fm.knowledge_current(doc_id,version) VALUES (:d,:v)"
                    " ON CONFLICT(doc_id) DO UPDATE SET version=excluded.version"
                ),
                {"d": doc_id, "v": version},
            )


def _url() -> str:
    import os

    raw = os.getenv("FARMMARGIN_TEST_DATABASE_URL")
    if not raw:
        pytest.skip("Isolated PostgreSQL URL required")
    return assert_safe_test_database_url(raw).replace("postgresql://", "postgresql+psycopg://")


def _login(url: str, role: str) -> Engine:
    eng = create_engine(url, poolclass=NullPool)

    @event.listens_for(eng, "connect")
    def restrict(dbapi: DBAPIConnection, entry: ConnectionPoolEntry) -> None:
        cur = dbapi.cursor()
        try:
            cur.execute(f"SET SESSION AUTHORIZATION {role}")
        finally:
            cur.close()
        dbapi.commit()

    return eng


@pytest.fixture(scope="module")
def env() -> Iterator[Env]:
    url = _url()
    admin = create_engine(url, poolclass=NullPool)
    with admin.connect() as c:
        taken = c.exec_driver_sql(
            "SELECT (SELECT count(*) FROM pg_roles WHERE rolname = ANY(%s))"
            " + (SELECT count(*) FROM pg_namespace WHERE nspname='fm')",
            (list(ROLES),),
        ).scalar()
        c.rollback()
    if taken:
        admin.dispose()
        pytest.fail("farmmargin roles or schema fm already exist; refusing to touch them")
    a, b = uuid4(), uuid4()
    created = False
    app, ingest = _login(url, "farmmargin_app"), _login(url, "farmmargin_ingest")
    try:
        with admin.begin() as c:
            for sql in (
                "CREATE ROLE farmmargin_app NOLOGIN NOSUPERUSER NOBYPASSRLS",
                "CREATE ROLE farmmargin_owner NOLOGIN NOSUPERUSER NOBYPASSRLS",
                "CREATE ROLE farmmargin_ingest NOLOGIN NOSUPERUSER NOBYPASSRLS",
                "CREATE SCHEMA fm AUTHORIZATION farmmargin_owner",
                "SET LOCAL ROLE farmmargin_owner",
            ):
                c.exec_driver_sql(sql)
            upgrade(c)
            c.exec_driver_sql("RESET ROLE")
            for t in (a, b):
                c.execute(text("INSERT INTO fm.tenants(id) VALUES (:t)"), {"t": t})
        created = True
        yield Env(admin, app, ingest, a, b)
    finally:
        app.dispose()
        ingest.dispose()
        if created:
            with admin.begin() as c:
                c.exec_driver_sql("DROP SCHEMA IF EXISTS fm CASCADE")
                c.exec_driver_sql(
                    "DROP OWNED BY farmmargin_app, farmmargin_owner, farmmargin_ingest"
                )
                for role in ROLES:
                    c.exec_driver_sql(f"DROP ROLE IF EXISTS {role}")
        admin.dispose()


def _state(e: pytest.ExceptionInfo[DBAPIError]) -> str | None:
    return getattr(e.value.orig, "sqlstate", None)


def _ids(chunks: Any) -> list[str]:
    return [c.chunk_id for c in chunks]


def test_reviewed_current_public_chunk_is_found_and_selected_end_to_end(env: Env) -> None:
    env.doc("d-e2e")
    env.chunk("c-e2e", "d-e2e", "Apply urea in two split doses for paddy at tillering")
    env.current("d-e2e", 1)
    store, ctx = env.store(env.a), env.ctx(env.a, crop="paddy")
    found = store.lexical("urea split doses", ctx)
    assert _ids(found) == ["c-e2e"]
    policy = RetrievalPolicy(
        allowed_authorities=frozenset({AUTH}),
        token_budget=4000,
        current_versions=store.current_versions(["d-e2e"]),
    )
    result = retrieve(ctx, policy, found, (), companions=store.companions(found))
    assert result.status is RetrievalStatus.OK
    assert [c.chunk_id for c in result.citations] == ["c-e2e"]


def test_empty_and_operator_only_queries_return_nothing(env: Env) -> None:
    store, ctx = env.store(env.a), env.ctx(env.a)
    assert store.lexical("   ", ctx) == ()
    assert store.lexical("& | ! ( )", ctx) == ()


@pytest.mark.parametrize(
    ("label", "doc_kw", "current"),
    [
        ("pending", {"review_status": "PENDING"}, False),
        ("rejected", {"review_status": "REJECTED"}, False),
        ("unknown-rights", {"rights": "UNKNOWN"}, True),
        ("expired", {"expires_on": date(2026, 6, 1)}, True),
        ("not-yet-effective", {"effective_from": date(2027, 1, 1)}, True),
    ],
)
def test_unusable_documents_are_never_candidates(
    env: Env, label: str, doc_kw: dict[str, Any], current: bool
) -> None:
    doc = f"d-bad-{label}"
    env.doc(doc, **doc_kw)
    env.chunk(f"c-bad-{label}", doc, f"quokka{label.replace('-', '')} remedy text")
    if current and doc_kw.get("review_status", "REVIEWED") == "REVIEWED":
        env.current(doc, 1)
    found = env.store(env.a).lexical(f"quokka{label.replace('-', '')}", env.ctx(env.a))
    assert found == ()


def test_expiry_day_itself_is_not_usable_in_ist(env: Env) -> None:
    env.doc("d-edge", expires_on=date(2026, 12, 12))  # first day it is NOT usable
    env.chunk("c-edge", "d-edge", "zebracrossing guidance edge")
    env.current("d-edge", 1)
    assert env.store(env.a).lexical("zebracrossing", env.ctx(env.a)) == ()


def test_unreviewed_document_cannot_be_made_current_and_pointer_only_moves_forward(
    env: Env,
) -> None:
    env.doc("d-ptr", 1)
    env.doc("d-ptr", 2, review_status="PENDING")
    env.doc("d-ptr", 3)
    env.current("d-ptr", 1)
    with env.admin.connect() as c, pytest.raises(DBAPIError) as e:
        c.exec_driver_sql("UPDATE fm.knowledge_current SET version=2 WHERE doc_id='d-ptr'")
    assert _state(e) == "FM032"
    env.current("d-ptr", 3)
    with env.admin.connect() as c, pytest.raises(DBAPIError) as e:
        c.exec_driver_sql("UPDATE fm.knowledge_current SET version=1 WHERE doc_id='d-ptr'")
    assert _state(e) == "FM032"


def test_superseded_version_is_not_returned_and_current_map_names_the_new_one(env: Env) -> None:
    env.doc("d-sup", 1)
    env.doc("d-sup", 2)
    env.chunk("c-sup-1", "d-sup", "narwhal seed treatment old advice", version=1)
    env.chunk("c-sup-2", "d-sup", "narwhal seed treatment new advice", version=2)
    env.current("d-sup", 1)
    store, ctx = env.store(env.a), env.ctx(env.a)
    assert _ids(store.lexical("narwhal", ctx)) == ["c-sup-1"]
    env.current("d-sup", 2)
    assert _ids(store.lexical("narwhal", ctx)) == ["c-sup-2"]
    assert store.current_versions(["d-sup", "d-missing"]) == {"d-sup": 2}


def test_withdrawn_document_is_not_returned(env: Env) -> None:
    env.doc("d-wd")
    env.chunk("c-wd", "d-wd", "pangolin withdrawn advice")
    env.current("d-wd", 1)
    store, ctx = env.store(env.a), env.ctx(env.a)
    assert _ids(store.lexical("pangolin", ctx)) == ["c-wd"]
    with env.admin.begin() as c:
        c.exec_driver_sql("DELETE FROM fm.knowledge_current WHERE doc_id='d-wd'")
    assert store.lexical("pangolin", ctx) == ()


def test_tenant_document_is_visible_to_its_tenant_only(env: Env) -> None:
    env.doc("d-ten", visibility="TENANT", tenant_id=env.a)
    env.chunk("c-ten", "d-ten", "okapi private tenant note")
    env.current("d-ten", 1)
    assert _ids(env.store(env.a).lexical("okapi", env.ctx(env.a))) == ["c-ten"]
    assert env.store(env.b).lexical("okapi", env.ctx(env.b)) == ()


def test_crop_stage_state_filter_narrows_and_wildcard_passes(env: Env) -> None:
    env.doc("d-crop", crops=["maize"])
    env.chunk("c-crop", "d-crop", "capybara maize note")
    env.current("d-crop", 1)
    store = env.store(env.a)
    assert store.lexical("capybara", env.ctx(env.a, crop="paddy")) == ()
    assert _ids(store.lexical("capybara", env.ctx(env.a, crop="maize"))) == ["c-crop"]
    assert _ids(store.lexical("capybara", env.ctx(env.a))) == ["c-crop"]  # not filtered


def test_language_not_allowed_is_not_returned(env: Env) -> None:
    env.doc("d-lang")
    env.chunk("c-lang", "d-lang", "lemur english note")
    env.current("d-lang", 1)
    ctx = RetrievalContext(
        tenant_id=str(env.a), as_of=NOW, locale="hi", allowed_languages=frozenset({"hi"})
    )
    assert env.store(env.a).lexical("lemur", ctx) == ()


def test_condition_group_travels_whole_through_companions(env: Env) -> None:
    env.doc("d-grp")
    env.chunk("c-grp-1", "d-grp", "gibbon restriction do not spray before rain", grp="g1", size=2)
    env.chunk(
        "c-grp-2", "d-grp", "applies only to the sample product label", ordinal=1, grp="g1", size=2
    )
    env.current("d-grp", 1)
    store, ctx = env.store(env.a), env.ctx(env.a)
    found = store.lexical("gibbon", ctx)
    assert _ids(found) == ["c-grp-1"]
    assert _ids(store.companions(found)) == ["c-grp-2"]
    policy = RetrievalPolicy(
        allowed_authorities=frozenset({AUTH}),
        token_budget=4000,
        current_versions=store.current_versions(["d-grp"]),
    )
    whole = retrieve(ctx, policy, found, (), companions=store.companions(found))
    assert sorted(c.chunk_id for c in whole.citations) == ["c-grp-1", "c-grp-2"]
    # without the sibling the core drops the restriction instead of showing half of it
    half = retrieve(ctx, policy, found, ())
    assert half.status is not RetrievalStatus.OK


def test_numeric_facts_come_back_as_decimal_never_float(env: Env) -> None:
    env.doc("d-num")
    env.chunk(
        "c-num",
        "d-num",
        "ibex urea dose per acre",
        facts='[{"name":"urea_kg_per_acre","value":"32.5","unit":"kg"}]',
    )
    env.current("d-num", 1)
    (chunk,) = env.store(env.a).lexical("ibex", env.ctx(env.a))
    assert str(chunk.numeric_facts[0].value) == "32.5"


def test_app_login_reads_but_cannot_write_and_nobody_can_change_a_row(env: Env) -> None:
    with env.app.connect() as c, pytest.raises(DBAPIError) as e:
        c.exec_driver_sql("DELETE FROM fm.knowledge_current")
    assert _state(e) == "42501"
    with env.app.connect() as c, pytest.raises(DBAPIError) as e:
        c.exec_driver_sql("UPDATE fm.knowledge_chunks SET body='x'")
    assert _state(e) == "42501"
    for sql in (
        "UPDATE fm.knowledge_documents SET rights='OPEN_LICENSE'",
        "DELETE FROM fm.knowledge_chunks",
        "TRUNCATE fm.knowledge_chunks",
    ):
        with env.admin.connect() as c, pytest.raises(DBAPIError) as e:
            c.exec_driver_sql(sql)
        assert _state(e) == "FM030"


def test_document_id_cannot_change_visibility_between_versions(env: Env) -> None:
    env.doc("d-vis", 1)
    with pytest.raises(DBAPIError) as e:
        env.doc("d-vis", 2, visibility="TENANT", tenant_id=env.a)
    assert _state(e) == "FM031"


def test_scope_and_review_shape_are_enforced_by_the_table(env: Env) -> None:
    with pytest.raises(DBAPIError) as e:
        env.doc("d-shape1", visibility="TENANT", tenant_id=None)
    assert _state(e) == "23514"
    with pytest.raises(DBAPIError) as e:
        env.doc("d-shape2", crops=[])
    assert _state(e) == "23514"
    with pytest.raises(DBAPIError) as e:
        env.doc("d-shape3", reviewed_by=None)  # REVIEWED needs a named reviewer
    assert _state(e) == "23514"


def test_ingest_login_loads_public_only(env: Env) -> None:
    ins = text("""INSERT INTO fm.knowledge_documents(doc_id,version,visibility,tenant_id,rights,
        authority,source,source_date,effective_from,crops,stages,states,review_status)
        VALUES (:d,1,:v,:t,'OFFICIAL_PUBLIC','sample-authority','SYNTHETIC',
        '2026-01-01','2026-01-01','{paddy}','{*}','{*}','PENDING')""")
    with env.ingest.begin() as c:
        c.execute(ins, {"d": "d-ing-pub", "v": "PUBLIC", "t": None})
    with env.ingest.connect() as c, pytest.raises(DBAPIError) as e:
        c.execute(ins, {"d": "d-ing-ten", "v": "TENANT", "t": env.a})
    assert _state(e) == "42501"
