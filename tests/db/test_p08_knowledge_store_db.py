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
from farmmargin.infrastructure.knowledge_store import KnowledgeStore, KnowledgeStoreError, _facts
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

    def ctx(self, tenant: UUID, as_of: datetime = NOW, **kw: Any) -> RetrievalContext:
        return RetrievalContext(
            tenant_id=str(tenant),
            as_of=as_of,
            locale="en",
            allowed_languages=frozenset({"en"}),
            **kw,
        )

    def publish(
        self,
        doc_id: str,
        chunks: list[tuple[str, str, dict[str, Any]]],
        *,
        version: int = 1,
        review: str | None = "REVIEWED",
        current: bool = True,
        **kw: Any,
    ) -> None:
        """Insert a sealed version as the owner: document, its chunks, then (optionally) review
        and pointer. Each step is its own commit so a refused step leaves the earlier ones."""
        self.insert_doc(doc_id, version, chunks, **kw)
        for i, (cid, body, extra) in enumerate(chunks):
            self.insert_chunk(cid, doc_id, body, version=version, ordinal=i, **extra)
        if review:
            self.review(doc_id, version, review, sha=_seal([b for _, b, _ in chunks]))
        if current and review == "REVIEWED":
            self.current(doc_id, version)

    def insert_doc(
        self,
        doc_id: str,
        version: int,
        chunks: list[tuple[str, str, dict[str, Any]]],
        engine: Engine | None = None,
        **kw: Any,
    ) -> None:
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
            "chunk_count": len(chunks),
            "content_sha256": _seal([b for _, b, _ in chunks]),
        }
        row.update(kw)
        with (engine or self.admin).begin() as c:
            c.execute(
                text("""INSERT INTO fm.knowledge_documents(doc_id,version,visibility,tenant_id,
                rights,authority,source,source_date,effective_from,expires_on,crops,stages,states,
                chunk_count,content_sha256) VALUES (:doc_id,:version,:visibility,:tenant_id,
                :rights,:authority,:source,:source_date,:effective_from,:expires_on,:crops,
                :stages,:states,:chunk_count,:content_sha256)"""),
                row,
            )

    def insert_chunk(
        self,
        cid: str,
        doc_id: str,
        body: str,
        *,
        version: int = 1,
        ordinal: int = 0,
        grp: str | None = None,
        size: int | None = None,
        facts: str = "[]",
        sha: str | None = None,
        engine: Engine | None = None,
    ) -> None:
        row = {
            "cid": cid,
            "doc": doc_id,
            "ver": version,
            "ord": ordinal,
            "body": body,
            "sha": sha or hashlib.sha256(body.encode()).hexdigest(),
            "grp": grp,
            "size": size,
            "facts": facts,
        }
        with (engine or self.admin).begin() as c:
            c.execute(
                text("""INSERT INTO fm.knowledge_chunks(chunk_id,doc_id,version,ordinal,language,
                body,body_sha256,applicability,condition_group_id,condition_group_size,
                numeric_facts) VALUES (:cid,:doc,:ver,:ord,'en',:body,:sha,'SYNTHETIC scope',
                :grp,:size,CAST(:facts AS jsonb))"""),
                row,
            )

    def review(self, doc_id: str, version: int, decision: str, *, sha: str) -> None:
        with self.admin.begin() as c:
            c.execute(
                text(
                    "INSERT INTO fm.knowledge_reviews(doc_id,version,decision,reviewed_by,"
                    "content_sha256) VALUES (:d,:v,:x,'reviewer1',:h)"
                ),
                {"d": doc_id, "v": version, "x": decision, "h": sha},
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


def _seal(bodies: list[str]) -> str:
    hashes = [hashlib.sha256(b.encode()).hexdigest() for b in bodies]
    return hashlib.sha256("\n".join(hashes).encode()).hexdigest()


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


def _one(cid: str, body: str, **extra: Any) -> list[tuple[str, str, dict[str, Any]]]:
    return [(cid, body, extra)]


def test_reviewed_current_public_chunk_is_found_and_selected_end_to_end(env: Env) -> None:
    env.publish("d-e2e", _one("c-e2e", "Apply urea in two split doses for paddy at tillering"))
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
    ("label", "doc_kw"),
    [
        ("unknown-rights", {"rights": "UNKNOWN"}),
        ("not-yet-effective", {"effective_from": date(2027, 1, 1)}),
    ],
)
def test_unusable_documents_are_never_candidates(
    env: Env, label: str, doc_kw: dict[str, Any]
) -> None:
    word = f"quokka{label.replace('-', '')}"
    env.publish(f"d-bad-{label}", _one(f"c-bad-{label}", f"{word} remedy text"), **doc_kw)
    assert env.store(env.a).lexical(word, env.ctx(env.a)) == ()


def test_expiry_day_itself_is_not_usable_in_ist(env: Env) -> None:
    env.publish(
        "d-edge", _one("c-edge", "zebracrossing guidance edge"), expires_on=date(2099, 1, 1)
    )
    store = env.store(env.a)
    eve = datetime(2098, 12, 31, 12, 0, tzinfo=UTC)
    late = datetime(2098, 12, 31, 20, 0, tzinfo=UTC)  # 01:30 IST on 1 Jan 2099
    assert _ids(store.lexical("zebracrossing", env.ctx(env.a, eve))) == ["c-edge"]
    assert store.lexical("zebracrossing", env.ctx(env.a, late)) == ()


def test_unreviewed_rejected_or_expired_versions_cannot_be_current(env: Env) -> None:
    env.publish("d-nore", _one("c-nore", "no review yet"), review=None)
    env.publish("d-rej", _one("c-rej", "rejected text"), review="REJECTED")
    env.publish(
        "d-old",
        _one("c-old", "already expired"),
        review="REVIEWED",
        current=False,
        effective_from=date(2025, 1, 1),
        expires_on=date(2025, 6, 1),
    )
    for doc in ("d-nore", "d-rej", "d-old"):
        with pytest.raises(DBAPIError) as e:
            env.current(doc, 1)
        assert _state(e) == "FM032", doc
    assert env.store(env.a).current_versions(["d-nore", "d-rej", "d-old"]) == {}


def test_pointer_only_moves_forward(env: Env) -> None:
    env.publish("d-ptr", _one("c-ptr-1", "pointer one"))
    env.publish("d-ptr", _one("c-ptr-2", "pointer two"), version=2, current=False)
    env.publish("d-ptr", _one("c-ptr-3", "pointer three"), version=3)
    for v in (1, 2, 3):  # back, a skipped version and the same one again
        with pytest.raises(DBAPIError) as e:
            env.current("d-ptr", v)
        assert _state(e) == "FM032"


def test_superseded_version_is_not_returned_and_current_map_names_the_new_one(env: Env) -> None:
    env.publish("d-sup", _one("c-sup-1", "narwhal seed treatment old advice"))
    env.publish(
        "d-sup", _one("c-sup-2", "narwhal seed treatment new advice"), version=2, current=False
    )
    store, ctx = env.store(env.a), env.ctx(env.a)
    assert _ids(store.lexical("narwhal", ctx)) == ["c-sup-1"]
    env.current("d-sup", 2)
    assert _ids(store.lexical("narwhal", ctx)) == ["c-sup-2"]
    assert store.current_versions(["d-sup", "d-missing"]) == {"d-sup": 2}


def test_withdrawn_document_is_not_returned(env: Env) -> None:
    env.publish("d-wd", _one("c-wd", "pangolin withdrawn advice"))
    store, ctx = env.store(env.a), env.ctx(env.a)
    assert _ids(store.lexical("pangolin", ctx)) == ["c-wd"]
    with env.admin.begin() as c:
        c.exec_driver_sql("DELETE FROM fm.knowledge_current WHERE doc_id='d-wd'")
    assert store.lexical("pangolin", ctx) == ()


def test_tenant_document_is_visible_to_its_tenant_only(env: Env) -> None:
    env.publish(
        "d-ten", _one("c-ten", "okapi private tenant note"), visibility="TENANT", tenant_id=env.a
    )
    assert _ids(env.store(env.a).lexical("okapi", env.ctx(env.a))) == ["c-ten"]
    assert env.store(env.b).lexical("okapi", env.ctx(env.b)) == ()


def test_crop_stage_state_filter_narrows_wildcard_passes_and_case_is_folded(env: Env) -> None:
    env.publish("d-crop", _one("c-crop", "capybara maize note"), crops=["maize"])
    store = env.store(env.a)
    assert store.lexical("capybara", env.ctx(env.a, crop="paddy")) == ()
    assert _ids(store.lexical("capybara", env.ctx(env.a, crop="maize"))) == ["c-crop"]
    assert _ids(store.lexical("capybara", env.ctx(env.a, crop="MAIZE"))) == ["c-crop"]
    assert _ids(store.lexical("capybara", env.ctx(env.a))) == ["c-crop"]  # not filtered
    with pytest.raises(DBAPIError) as e:  # a stored tag is lower-case only
        env.publish("d-upper", _one("c-upper", "x"), crops=["Maize"])
    assert _state(e) == "23514"


def test_language_not_allowed_is_not_returned(env: Env) -> None:
    env.publish("d-lang", _one("c-lang", "lemur english note"))
    ctx = RetrievalContext(
        tenant_id=str(env.a), as_of=NOW, locale="hi", allowed_languages=frozenset({"hi"})
    )
    assert env.store(env.a).lexical("lemur", ctx) == ()


def test_condition_group_travels_whole_through_companions(env: Env) -> None:
    env.publish(
        "d-grp",
        [
            ("c-grp-1", "gibbon restriction do not spray before rain", {"grp": "g1", "size": 2}),
            ("c-grp-2", "applies only to the sample product label", {"grp": "g1", "size": 2}),
        ],
    )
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
    assert retrieve(ctx, policy, found, ()).status is not RetrievalStatus.OK


def test_numeric_facts_are_exact_decimal_strings_only(env: Env) -> None:
    env.publish(
        "d-num",
        _one(
            "c-num",
            "ibex urea dose per acre",
            facts='[{"name":"urea_kg_per_acre","value":"32.5","unit":"kg"}]',
        ),
    )
    (chunk,) = env.store(env.a).lexical("ibex", env.ctx(env.a))
    assert str(chunk.numeric_facts[0].value) == "32.5"
    # a JSON number would be read by the driver as a binary float: the column refuses it
    env.insert_doc("d-numbad", 1, _one("c-numbad", "x"))
    for bad in ('[{"name":"x","value":32.5}]', '[{"name":"x"}]', '[{"value":"1"}]'):
        with pytest.raises(DBAPIError) as e:
            env.insert_chunk("c-numbad", "d-numbad", "x", facts=bad)
        assert _state(e) == "23514", bad
    # and the reader refuses one that got past a bad writer
    with pytest.raises(KnowledgeStoreError) as c:
        _facts([{"name": "x", "value": 32.5}])
    assert c.value.code == "CORRUPT_ROW"


def test_chunk_hash_must_match_the_text(env: Env) -> None:
    env.insert_doc("d-hash", 1, _one("c-hash", "real text"))
    with pytest.raises(DBAPIError) as e:
        env.insert_chunk("c-hash", "d-hash", "real text", sha="0" * 64)
    assert _state(e) == "23514"


def test_sealed_version_takes_no_extra_chunk_and_review_needs_the_whole_text(env: Env) -> None:
    chunks: list[tuple[str, str, dict[str, Any]]] = [
        ("c-s-0", "first sealed", {}),
        ("c-s-1", "second sealed", {}),
    ]
    env.insert_doc("d-seal", 1, chunks)
    env.insert_chunk("c-s-0", "d-seal", "first sealed", ordinal=0)
    with pytest.raises(DBAPIError) as e:  # review before the version is complete
        env.review("d-seal", 1, "REVIEWED", sha=_seal(["first sealed", "second sealed"]))
    assert _state(e) == "FM033"
    env.insert_chunk("c-s-1", "d-seal", "second sealed", ordinal=1)
    with pytest.raises(DBAPIError) as e:  # a review of other text
        env.review("d-seal", 1, "REVIEWED", sha="0" * 64)
    assert _state(e) == "FM033"
    env.review("d-seal", 1, "REVIEWED", sha=_seal(["first sealed", "second sealed"]))
    env.current("d-seal", 1)
    for engine in (env.admin, env.ingest):  # nobody adds text to a reviewed, current version
        with pytest.raises(DBAPIError) as e:
            env.insert_chunk("c-s-2", "d-seal", "slipped in later", ordinal=2, engine=engine)
        assert _state(e) == "FM033"


def test_a_document_whose_claimed_hash_is_false_cannot_be_reviewed_or_current(env: Env) -> None:
    env.insert_doc("d-lie", 1, _one("c-lie", "claimed text"), content_sha256="a" * 64)
    env.insert_chunk("c-lie", "d-lie", "actual different text")
    with pytest.raises(DBAPIError) as e:
        env.review("d-lie", 1, "REVIEWED", sha="a" * 64)
    assert _state(e) == "FM033"


def test_ingest_login_can_load_public_text_but_never_review_or_publish_it(env: Env) -> None:
    chunks: list[tuple[str, str, dict[str, Any]]] = _one(
        "c-ing", "ocelot loaded by the ingest login"
    )
    env.insert_doc("d-ing", 1, chunks, engine=env.ingest)
    env.insert_chunk("c-ing", "d-ing", "ocelot loaded by the ingest login", engine=env.ingest)
    with pytest.raises(DBAPIError) as e:
        env.insert_doc(
            "d-ing-ten", 1, chunks, engine=env.ingest, visibility="TENANT", tenant_id=env.a
        )
    assert _state(e) == "42501"
    for sql in (
        "INSERT INTO fm.knowledge_reviews(doc_id,version,decision,reviewed_by,content_sha256)"
        f" VALUES ('d-ing',1,'REVIEWED','bot','{_seal(['ocelot loaded by the ingest login'])}')",
        "INSERT INTO fm.knowledge_current(doc_id,version) VALUES ('d-ing',1)",
        "UPDATE fm.knowledge_current SET version=9",
        "DELETE FROM fm.knowledge_current",
    ):
        with env.ingest.connect() as c, pytest.raises(DBAPIError) as e:
            c.exec_driver_sql(sql)
        assert _state(e) == "42501", sql
    # still unreviewed and not current, so nobody can retrieve it
    assert env.store(env.a).lexical("ocelot", env.ctx(env.a)) == ()


def test_app_login_reads_but_cannot_write_and_nobody_can_change_a_row(env: Env) -> None:
    for sql in (
        "DELETE FROM fm.knowledge_current",
        "UPDATE fm.knowledge_chunks SET body='x'",
        "INSERT INTO fm.knowledge_reviews(doc_id,version,decision,reviewed_by,content_sha256)"
        " VALUES ('x',1,'REVIEWED','y','z')",
    ):
        with env.app.connect() as c, pytest.raises(DBAPIError) as e:
            c.exec_driver_sql(sql)
        assert _state(e) == "42501", sql
    for sql in (
        "UPDATE fm.knowledge_documents SET rights='OPEN_LICENSE'",
        "DELETE FROM fm.knowledge_chunks",
        "TRUNCATE fm.knowledge_chunks",
        "UPDATE fm.knowledge_reviews SET decision='REJECTED'",
    ):
        with env.admin.connect() as c, pytest.raises(DBAPIError) as e:
            c.exec_driver_sql(sql)
        assert _state(e) == "FM030", sql


def test_document_id_cannot_change_visibility_between_versions(env: Env) -> None:
    env.publish("d-vis", _one("c-vis-1", "vis one"), version=1)
    with pytest.raises(DBAPIError) as e:
        env.insert_doc("d-vis", 2, _one("c-vis-2", "vis two"), visibility="TENANT", tenant_id=env.a)
    assert _state(e) == "FM031"


def test_scope_and_tag_shape_are_enforced_by_the_table(env: Env) -> None:
    with pytest.raises(DBAPIError) as e:
        env.insert_doc("d-shape1", 1, _one("c", "x"), visibility="TENANT", tenant_id=None)
    assert _state(e) == "23514"
    with pytest.raises(DBAPIError) as e:
        env.insert_doc("d-shape2", 1, _one("c", "x"), crops=[])
    assert _state(e) == "23514"


def test_admin_flow_load_review_publish_end_to_end(env: Env) -> None:
    from farmmargin.domain.knowledge.manifest import VersionIn
    from farmmargin.infrastructure import knowledge_admin as ka

    v = VersionIn.model_validate(
        {
            "doc_id": "d-admin",
            "version": 1,
            "rights": "OFFICIAL_PUBLIC",
            "authority": AUTH,
            "source": "SYNTHETIC source",
            "source_date": "2026-01-01",
            "effective_from": "2026-01-01",
            "crops": ["paddy"],
            "stages": ["*"],
            "states": ["*"],
            "chunks": [
                {
                    "chunk_id": "c-admin-1",
                    "language": "en",
                    "text": "mongoose label text one",
                    "applicability": "SYNTHETIC",
                    "condition_group": "g",
                    "condition_group_size": 2,
                    "numeric_facts": [{"name": "dose", "value": "1.50", "unit": "kg"}],
                },
                {
                    "chunk_id": "c-admin-2",
                    "language": "en",
                    "text": "condition text two",
                    "applicability": "SYNTHETIC",
                    "condition_group": "g",
                    "condition_group_size": 2,
                },
            ],
        }
    )
    with env.ingest.begin() as c:
        seal = ka.load_version(c, v)
    assert (seal.stored_chunks, seal.decision) == (2, None)
    assert seal.content_sha256 == v.content_sha256  # Python and database agree on the seal
    ctx = env.ctx(env.a)
    assert env.store(env.a).lexical("mongoose", ctx) == ()  # loaded, not yet retrievable

    with env.ingest.begin() as c, pytest.raises(ka.KnowledgeAdminError) as e:
        ka.publish(c, "d-admin", 1)
    assert e.value.code == "FORBIDDEN"
    with env.admin.begin() as c, pytest.raises(ka.KnowledgeAdminError) as e:
        ka.record_review(c, "d-admin", 1, decision="REVIEWED", reviewer="r1", seen_sha256="0" * 64)
    assert e.value.code == "SEAL_MISMATCH"  # not the text the reviewer saw
    with env.admin.begin() as c, pytest.raises(ka.KnowledgeAdminError) as e:
        ka.publish(c, "d-admin", 1)
    assert e.value.code == "NOT_PUBLISHABLE"  # unreviewed

    with env.admin.begin() as c:
        done = ka.record_review(
            c, "d-admin", 1, decision="REVIEWED", reviewer="r1", seen_sha256=seal.content_sha256
        )
        ka.publish(c, "d-admin", 1)
    assert done.decision == "REVIEWED"
    found = env.store(env.a).lexical("mongoose", ctx)
    assert _ids(found) == ["c-admin-1"]
    assert str(found[0].numeric_facts[0].value) == "1.50"
    assert _ids(env.store(env.a).companions(found)) == ["c-admin-2"]
    with env.ingest.begin() as c, pytest.raises(ka.KnowledgeAdminError) as e:
        ka.load_version(c, v)  # the same version cannot be loaded twice
    assert e.value.code == "ALREADY_EXISTS"
