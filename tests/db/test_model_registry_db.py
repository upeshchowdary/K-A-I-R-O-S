"""P05 model registry tables (v019): append-only, staff-only writes, and the trigger's second check.

Runs in one rolled-back sandbox on the isolated test database. SYNTHETIC cards only; the REAL-kind
cards exercise the promotion path and describe no real model or data.
"""

import os
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

import pytest
from sqlalchemy import Connection, create_engine, text
from sqlalchemy.exc import DBAPIError
from tests.unit.test_model_registry import card

from farmmargin.core.contracts import canonical_hash, canonical_json
from farmmargin.infrastructure.db_guard import assert_safe_test_database_url
from farmmargin.infrastructure.migrations import upgrade
from farmmargin.intelligence.ml.registry import ModelCard, card_sha256

pytestmark = pytest.mark.db
T0 = datetime(2026, 12, 1, 4, 30, tzinfo=UTC)
SCOPE = "SYNTHETIC|paddy|all-markets"


def _as(conn: Connection, tenant: UUID, member: UUID) -> None:
    conn.execute(
        text("SELECT set_config('fm.tenant_id',:t,true), set_config('fm.member_id',:m,true)"),
        {"t": str(tenant), "m": str(member)},
    )


def _card(
    conn: Connection, tenant: UUID, member: UUID, c: ModelCard, as_member: UUID | None = None
) -> UUID:
    _as(conn, tenant, as_member or member)
    entry = uuid4()
    conn.execute(
        text("""INSERT INTO fm.model_cards(tenant_id,id,model_id,version,target,series_scope,
        data_kind,card,card_sha256,request_sha256,idempotency_key,actor_membership_id,recorded_at)
        VALUES (:t,:id,:model,:version,:target,:scope,:kind,CAST(:card AS jsonb),:sha,:req,:idem,
        :m,:at)"""),
        dict(
            t=tenant,
            id=entry,
            model=c.model_id,
            version=c.version,
            target=c.target,
            scope=c.series_scope,
            kind=c.data_kind,
            card=canonical_json(c),
            sha=card_sha256(c),
            req=canonical_hash({"card": c.version}),
            idem=str(uuid4()),
            m=member,
            at=T0,
        ),
    )
    return entry


def _event(
    conn: Connection,
    tenant: UUID,
    member: UUID,
    entry: UUID,
    seq: int,
    action: str,
    *,
    replaces: UUID | None = None,
    until: datetime | None = None,
    reason: str | None = None,
    scope: str = SCOPE,
) -> None:
    _as(conn, tenant, member)
    promote = action == "PROMOTE"
    args: dict[str, Any] = dict(
        t=tenant,
        entry=entry,
        scope=scope,
        seq=seq,
        action=action,
        replaces=replaces,
        until=until if until is not None or not promote else T0 + timedelta(days=90),
        gate="c" * 64 if promote else None,
        reason=reason,
        req="d" * 64,
        idem=str(uuid4()),
        m=member,
        at=T0,
    )
    conn.execute(
        text("""INSERT INTO fm.model_registry_events(tenant_id,entry_id,target,series_scope,
        scope_seq,action,replaces_entry_id,review_valid_until,gate_sha256,reason,request_sha256,
        idempotency_key,actor_membership_id,recorded_at) VALUES (:t,:entry,'M01',:scope,:seq,
        :action,:replaces,:until,:gate,:reason,:req,:idem,:m,:at)"""),
        args,
    )


def _refused(conn: Connection, fn: Any, *args: Any, **kw: Any) -> None:
    with pytest.raises(DBAPIError), conn.begin_nested():
        fn(conn, *args, **kw)


def test_model_registry_tables() -> None:
    url = os.getenv("FARMMARGIN_TEST_DATABASE_URL")
    if not url:
        pytest.skip("Isolated PostgreSQL URL required")
    dsn = assert_safe_test_database_url(url).replace("postgresql://", "postgresql+psycopg://")
    engine = create_engine(dsn)
    try:
        with engine.connect() as conn, conn.begin() as sandbox:
            conn.exec_driver_sql("CREATE ROLE farmmargin_app NOLOGIN NOSUPERUSER NOBYPASSRLS")
            conn.exec_driver_sql("CREATE ROLE farmmargin_ingest NOLOGIN NOSUPERUSER NOBYPASSRLS")
            conn.exec_driver_sql("CREATE ROLE farmmargin_owner NOLOGIN NOSUPERUSER NOBYPASSRLS")
            conn.exec_driver_sql("CREATE SCHEMA fm AUTHORIZATION farmmargin_owner")
            conn.exec_driver_sql("SET LOCAL ROLE farmmargin_owner")
            upgrade(conn)
            t, other = uuid4(), uuid4()
            conn.execute(text("INSERT INTO fm.tenants(id) VALUES (:a),(:b)"), dict(a=t, b=other))
            # Identity rows are provisioned by the bootstrap session: fm.users forces RLS even
            # for the schema owner, and the app role may only read its own identity.
            conn.exec_driver_sql("RESET ROLE")
            users = {name: uuid4() for name in ("omar", "sana", "rita", "fara")}
            for name, uid in users.items():
                conn.execute(
                    text("INSERT INTO fm.users(id,issuer,subject) VALUES (:u,'synthetic',:s)"),
                    dict(u=uid, s=name),
                )
            members: dict[str, UUID] = {}
            for label, user, role in (
                ("omar", "omar", "operator"),
                ("omar_rev", "omar", "agronomist_reviewer"),  # same person, second role
                ("sana", "sana", "operator"),
                ("rita", "rita", "agronomist_reviewer"),
                ("fara", "fara", "farmer"),
            ):
                members[label] = conn.execute(
                    text("""INSERT INTO fm.memberships(tenant_id,user_id,role)
                    VALUES (:t,:u,:r) RETURNING id"""),
                    dict(t=t, u=users[user], r=role),
                ).scalar_one()
            conn.exec_driver_sql("SET LOCAL ROLE farmmargin_app")
            omar, omar_rev, sana, rita, fara = (
                members[n] for n in ("omar", "omar_rev", "sana", "rita", "fara")
            )

            # Only staff register cards, as themselves.
            _refused(conn, _card, t, fara, card("v1"))
            _refused(conn, _card, t, omar, card("v1"), as_member=sana)  # acting as another
            v1 = _card(conn, t, omar, card("v1"))
            v2 = _card(conn, t, omar, card("v2"))
            syn = _card(conn, t, omar, card("s1", kind="SYNTHETIC"))
            bad = _card(conn, t, omar, card("u1", authorized=False))
            _refused(conn, _card, t, omar, card("v1"))  # one card per version

            # SUBMIT by an operator; promotions need a reviewer who is another person.
            _event(conn, t, sana, v1, 1, "SUBMIT")
            _refused(conn, _event, t, sana, v1, 2, "SUBMIT")  # already a candidate
            _refused(conn, _event, t, sana, v1, 2, "PROMOTE")  # operators do not promote
            _refused(conn, _event, t, omar_rev, v1, 2, "PROMOTE")  # registrant, other role
            _refused(conn, _event, t, rita, v1, 2, "PROMOTE", until=T0 + timedelta(days=367))
            _refused(conn, _event, t, rita, v1, 3, "PROMOTE")  # gap in the scope sequence
            _refused(conn, _event, t, rita, v1, 2, "REJECT")  # reason required
            _event(conn, t, rita, v1, 2, "PROMOTE")
            _refused(conn, _event, t, rita, v1, 2, "RETIRE", reason="race")  # seq taken

            # One champion: v2 must name v1, and v1 is retired by that same row.
            _event(conn, t, sana, v2, 3, "SUBMIT")
            _refused(conn, _event, t, rita, v2, 4, "PROMOTE")
            _event(conn, t, rita, v2, 4, "PROMOTE", replaces=v1)
            _refused(conn, _event, t, rita, v1, 5, "RETIRE", reason="not champion")
            _event(conn, t, rita, v1, 5, "PROMOTE", replaces=v2)  # rollback
            _refused(conn, _event, t, rita, v2, 6, "REJECT", reason="retired, not a candidate")

            # Synthetic evidence or unreviewed training rights never become champion.
            _event(conn, t, sana, syn, 6, "SUBMIT")
            _refused(conn, _event, t, rita, syn, 7, "PROMOTE", replaces=v1)
            _event(conn, t, sana, bad, 7, "SUBMIT")
            _refused(conn, _event, t, rita, bad, 8, "PROMOTE", replaces=v1)
            _event(conn, t, rita, syn, 8, "REJECT", reason="synthetic only")
            _refused(conn, _event, t, sana, syn, 9, "SUBMIT")  # rejected is final

            for table in ("model_cards", "model_registry_events"):
                for statement in (
                    f"UPDATE fm.{table} SET recorded_at=recorded_at",
                    f"DELETE FROM fm.{table}",
                ):
                    with pytest.raises(DBAPIError), conn.begin_nested():
                        conn.exec_driver_sql(statement)
            rows = conn.execute(
                text("""SELECT c.version,e.action FROM fm.model_registry_events e
                JOIN fm.model_cards c ON c.tenant_id=e.tenant_id AND c.id=e.entry_id
                ORDER BY e.scope_seq""")
            ).all()
            assert [tuple(r) for r in rows] == [
                ("v1", "SUBMIT"),
                ("v1", "PROMOTE"),
                ("v2", "SUBMIT"),
                ("v2", "PROMOTE"),
                ("v1", "PROMOTE"),
                ("s1", "SUBMIT"),
                ("u1", "SUBMIT"),
                ("s1", "REJECT"),
            ]
            conn.execute(text("SELECT set_config('fm.tenant_id',:t,true)"), {"t": str(other)})
            assert conn.exec_driver_sql("SELECT count(*) FROM fm.model_cards").scalar() == 0
            sandbox.rollback()
    finally:
        engine.dispose()
