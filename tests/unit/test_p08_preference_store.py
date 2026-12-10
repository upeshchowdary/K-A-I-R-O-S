"""P08 preference store: row mapping and validation (no database). All ids are SYNTHETIC."""

from __future__ import annotations

import importlib.util
from collections.abc import Mapping
from datetime import UTC, datetime, timedelta, timezone
from pathlib import Path
from typing import Any, cast
from uuid import UUID

import pytest
from sqlalchemy.exc import DBAPIError

from farmmargin.infrastructure import preference_store as ps
from farmmargin.infrastructure.preference_store import PreferenceStoreError
from farmmargin.intelligence.graph import preferences as pf
from farmmargin.intelligence.graph.preferences import (
    IST,
    Actor,
    ActorRole,
    ConsentDecision,
    Kind,
    PreferenceError,
    PreferenceEvent,
    PreferenceKey,
    Source,
)

pytestmark = pytest.mark.unit

TENANT = UUID("11111111-1111-4111-8111-111111111111")
FARM = UUID("22222222-2222-4222-8222-222222222222")
OTHER_FARM = UUID("33333333-3333-4333-8333-333333333333")
T0 = datetime(2026, 12, 10, 6, 0, tzinfo=UTC)
FARMER = Actor("u-farmer", ActorRole.FARMER, True)
SYSTEM = Actor("job-1", ActorRole.SYSTEM, True)
GRANTED = ConsentDecision(str(TENANT), str(FARM), pf.PERSONALIZATION_PURPOSE, True)
MIGRATION = Path(ps.__file__).parent / "alembic" / "versions" / "v026.py"

VALUES: dict[PreferenceKey, Any] = {
    PreferenceKey.RESPONSE_LANGUAGE: "te-IN",
    PreferenceKey.AREA_UNIT: " Guntha ",
    PreferenceKey.WEIGHT_UNIT: "QTL",
    PreferenceKey.CHANNEL: "voice",
    PreferenceKey.QUIET_HOURS: "21:30-05:30",
    PreferenceKey.PREFERRED_MANDIS: ["mandi-b", "mandi-a"],
    PreferenceKey.EXPLAIN_LEVEL: "brief",
}


def _event(
    key: PreferenceKey = PreferenceKey.AREA_UNIT,
    kind: Kind = Kind.PROPOSED,
    *,
    event_id: str = "e-1",
    farm: UUID = FARM,
    at: datetime = T0,
    actor: Actor = FARMER,
    value: Any = None,
    proposal_id: str | None = None,
) -> PreferenceEvent:
    if kind is Kind.REVOKED:
        return PreferenceEvent(event_id, str(TENANT), str(farm), kind, key, at, actor)
    value = VALUES[key] if value is None else value
    if kind is Kind.CONFIRMED:
        return PreferenceEvent(
            event_id, str(TENANT), str(farm), kind, key, at, actor, value, proposal_id=proposal_id
        )
    return PreferenceEvent(
        event_id, str(TENANT), str(farm), kind, key, at, actor, value,
        source=Source.FARMER_STATED, evidence_id="msg-1",
    )  # fmt: skip


def _row(event: PreferenceEvent) -> dict[str, Any]:
    """What the database hands back: the typed columns, with the instant in another zone."""
    row = ps.event_params(TENANT, event)
    row["recorded_at"] = row["recorded_at"].astimezone(IST)
    return row


class _NoRowsDb:
    """A session that may only read the clock: any other statement is a failure."""

    def __init__(self, now: datetime) -> None:
        self.now = now

    async def scalar(self, *_: Any, **__: Any) -> datetime:
        return self.now

    async def execute(self, *_: Any, **__: Any) -> None:
        raise AssertionError("no event may be read without consent")


def _db(now: datetime) -> Any:
    return _NoRowsDb(now)


# ---- migration is pinned to the core's registry ---------------------------------------------


def _migration() -> Any:
    spec = importlib.util.spec_from_file_location("v026_under_test", MIGRATION)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_migration_sets_equal_the_core_registry() -> None:
    m = _migration()
    assert m.revision == "026_farm_preferences" and m.down_revision == "025_agent_checkpoints"
    assert set(m.KEYS) == {k.value for k in PreferenceKey}
    assert set(m.KINDS) == {k.value for k in Kind}
    assert set(m.SOURCES) == {s.value for s in Source}
    assert set(m.ROLES) == {r.value for r in ActorRole} - {"MODEL"}  # a model writes no event
    assert set(m.LANGUAGES) == pf.LANGUAGES
    assert set(m.AREA_UNITS) == pf.AREA_UNITS and not {"bag", "bigha"} & set(m.AREA_UNITS)
    assert set(m.WEIGHT_UNITS) == pf.WEIGHT_UNITS
    assert set(m.CHANNELS) == pf.CHANNELS
    assert set(m.EXPLAIN_LEVELS) == pf.EXPLAIN_LEVELS
    assert m.MAX_MANDIS == pf.MAX_MANDIS
    assert m.ID == "'^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$'"  # same shape as the core's _ID
    with pytest.raises(RuntimeError):  # like every sibling: restore the backup, never downgrade
        m.downgrade()


def test_migration_value_shape_names_every_key_and_no_free_text_column() -> None:
    m = _migration()
    for key in m.KEYS:
        assert f"pref_key='{key}'" in m.VALUE_SHAPE
    source = MIGRATION.read_text(encoding="utf-8")
    for free_text in ("jsonb", "json,", "note", "comment", "message", "description"):
        assert free_text not in source.split("def upgrade", 1)[1].split("CREATE TABLE", 2)[1], (
            free_text
        )


# ---- event -> columns -> event --------------------------------------------------------------


@pytest.mark.parametrize("key", list(PreferenceKey))
def test_every_key_round_trips_through_typed_columns(key: PreferenceKey) -> None:
    proposed = _event(key)
    confirmed = _event(
        key, Kind.CONFIRMED, event_id="e-2", at=T0 + timedelta(minutes=1), proposal_id="e-1"
    )
    revoked = _event(key, Kind.REVOKED, event_id="e-3", at=T0 + timedelta(minutes=2))
    for e in (proposed, confirmed, revoked):
        assert ps.row_to_event(_row(e)) == e


def test_farmer_typed_values_are_stored_canonical_and_typed() -> None:
    area = ps.event_params(TENANT, _event(PreferenceKey.AREA_UNIT))
    assert area["value_token"] == "gunta" and area["quiet_start"] is None  # " Guntha " -> gunta
    weight = ps.event_params(TENANT, _event(PreferenceKey.WEIGHT_UNIT))
    assert weight["value_token"] == "quintal"
    lang = ps.event_params(TENANT, _event(PreferenceKey.RESPONSE_LANGUAGE))
    assert lang["value_token"] == "te"
    quiet = ps.event_params(TENANT, _event(PreferenceKey.QUIET_HOURS))
    assert (quiet["quiet_start"], quiet["quiet_end"]) == (21 * 60 + 30, 5 * 60 + 30)
    assert quiet["value_token"] is None and quiet["mandi_ids"] is None
    mandis = ps.event_params(TENANT, _event(PreferenceKey.PREFERRED_MANDIS))
    assert mandis["mandi_ids"] == ["mandi-b", "mandi-a"]  # the farmer's priority order is kept
    revoked = ps.event_params(TENANT, _event(PreferenceKey.AREA_UNIT, Kind.REVOKED))
    assert {revoked[c] for c in ("value_token", "quiet_start", "quiet_end", "mandi_ids")} == {None}
    assert revoked["source"] is None and revoked["evidence_id"] is None


@pytest.mark.parametrize("unit", ["bag", "bigha", "Bigha", "0", "", "acre; DROP TABLE"])
def test_units_without_a_fixed_size_and_free_text_never_become_a_row(unit: str) -> None:
    with pytest.raises(PreferenceError):
        _event(PreferenceKey.AREA_UNIT, value=unit or " ")


def test_ist_clock_is_stored_as_the_same_instant() -> None:
    ist_noon = datetime(2026, 12, 10, 12, 0, tzinfo=timezone(timedelta(hours=5, minutes=30)))
    e = _event(at=ist_noon)
    params = ps.event_params(TENANT, e)
    assert params["recorded_at"] == datetime(2026, 12, 10, 6, 30, tzinfo=UTC)
    assert ps.row_to_event(_row(e)).at == ist_noon  # an instant, whatever zone the database uses
    with pytest.raises(PreferenceError):
        _event(at=datetime(2026, 12, 10, 12, 0))  # a naive clock is refused, never assumed


def test_scope_is_the_callers_tenant_and_a_canonical_farm_uuid() -> None:
    e = _event()
    assert ps.event_farm(TENANT, e) == FARM
    with pytest.raises(PreferenceError, match="SCOPE_MISMATCH"):
        ps.event_params(OTHER_FARM, e)  # a farm uuid is not this tenant's id
    with pytest.raises(PreferenceStoreError, match="BAD_TENANT"):
        ps.event_params(cast(Any, str(TENANT)), e)
    legacy = PreferenceEvent(
        "e-9", str(TENANT), "farm-1", Kind.REVOKED, PreferenceKey.CHANNEL, T0, FARMER
    )
    with pytest.raises(PreferenceError, match="BAD_farm_id"):
        ps.event_farm(TENANT, legacy)
    lettered = str(UUID("abcdefab-cdef-4abc-8def-abcdefabcdef"))
    shouted = PreferenceEvent(
        "e-9", str(TENANT), lettered.upper(), Kind.REVOKED, PreferenceKey.CHANNEL, T0, FARMER
    )
    with pytest.raises(PreferenceError, match="BAD_farm_id"):
        ps.event_farm(TENANT, shouted)  # one spelling only, or a resend could look different


@pytest.mark.parametrize("bad", [None, "e-1", object()])
async def test_append_checks_its_arguments_before_touching_the_database(bad: Any) -> None:
    db: Any = None  # any database use would fail with AttributeError
    catalog = frozenset({"mandi-a", "mandi-b"})
    with pytest.raises(PreferenceError, match="BAD_event"):
        await ps.append(db, TENANT, bad, GRANTED, known_market_ids=catalog)
    with pytest.raises(PreferenceError, match="BAD_consent"):
        await ps.append(db, TENANT, _event(), bad, known_market_ids=catalog)
    with pytest.raises(PreferenceError, match="BAD_market_catalog"):
        await ps.append(db, TENANT, _event(), GRANTED, known_market_ids=bad)
    with pytest.raises(PreferenceError, match="BAD_market_catalog"):
        await ps.append(db, TENANT, _event(), GRANTED, known_market_ids=cast(Any, {"mandi-a"}))
    with pytest.raises(PreferenceStoreError, match="BAD_TENANT"):
        await ps.append(db, cast(Any, bad), _event(), GRANTED, known_market_ids=catalog)


# ---- corrupt rows are errors, never skipped -------------------------------------------------


def _bad(**change: Any) -> dict[str, Any]:
    return {**_row(_event(PreferenceKey.QUIET_HOURS)), **change}


@pytest.mark.parametrize(
    "row",
    [
        _bad(pref_key="free_text_note"),
        _bad(kind="DELETED"),
        _bad(actor_role="MODEL"),
        _bad(actor_role="ROOT"),
        _bad(quiet_start=0, quiet_end=30),  # under an hour of quiet
        _bad(quiet_start=0, quiet_end=13 * 60),  # over twelve hours
        _bad(quiet_start=None),
        _bad(quiet_start=1440),
        _bad(source="GUESSED"),
        _bad(recorded_at=None),
        _bad(event_id=" spaced id"),
        _bad(tenant_id="not-a-uuid-but-valid-id!"),
        {**_row(_event(PreferenceKey.AREA_UNIT)), "value_token": "bigha"},
        {**_row(_event(PreferenceKey.AREA_UNIT)), "value_token": None},
        {**_row(_event(PreferenceKey.PREFERRED_MANDIS)), "mandi_ids": ["m-1", "m-1"]},
        {**_row(_event(PreferenceKey.PREFERRED_MANDIS)), "mandi_ids": None},
        {**_row(_event(PreferenceKey.PREFERRED_MANDIS)), "mandi_ids": ["m"] * 6},
        {**_row(_event(PreferenceKey.AREA_UNIT, Kind.REVOKED)), "value_token": "acre"},
    ],
)
def test_a_row_the_core_refuses_is_corrupt_not_skipped(row: Mapping[str, Any]) -> None:
    with pytest.raises(PreferenceStoreError) as e:
        ps.row_to_event(row)
    assert e.value.code == "CORRUPT_ROW"
    assert "acre" not in str(e.value) and str(TENANT) not in str(e.value)  # no value in errors


def test_a_missing_column_is_corrupt() -> None:
    row = _row(_event())
    del row["actor_authorized"]
    with pytest.raises(PreferenceStoreError, match="CORRUPT_ROW"):
        ps.row_to_event(row)


# ---- erasure tombstones ---------------------------------------------------------------------


def test_tombstones_are_the_cores_one_per_id_sorted() -> None:
    rows = [
        _row(_event(event_id="e-b")),
        _row(_event(PreferenceKey.CHANNEL, Kind.REVOKED, event_id="e-a")),
    ]
    got = ps.tombstones_for(TENANT, FARM, rows)
    assert [t.event_id for t in got] == ["e-a", "e-b"]
    assert got == pf.erase(
        [ps.row_to_event(r) for r in rows], tenant_id=str(TENANT), farm_id=str(FARM)
    )


def test_erasure_does_not_depend_on_a_row_still_being_readable() -> None:
    rows = [_row(_event(event_id="e-ok")), {**_row(_event(event_id="e-old")), "pref_key": "gone"}]
    got = ps.tombstones_for(TENANT, FARM, rows)
    assert [t.event_id for t in got] == ["e-ok", "e-old"]
    assert ps.tombstones_for(TENANT, FARM, []) == ()


def test_another_farms_row_is_never_tombstoned() -> None:
    with pytest.raises(PreferenceError, match="SCOPE_MISMATCH"):
        ps.tombstones_for(TENANT, FARM, [_row(_event(farm=OTHER_FARM))])


# ---- reads: consent gate and clock ----------------------------------------------------------


async def test_no_consent_reads_nothing_and_never_queries_events() -> None:
    now = T0 + timedelta(days=1)
    db = _db(now)
    revoked = ConsentDecision(str(TENANT), str(FARM), pf.PERSONALIZATION_PURPOSE, False)
    wrong_farm = ConsentDecision(str(TENANT), str(OTHER_FARM), pf.PERSONALIZATION_PURPOSE, True)
    wrong_purpose = ConsentDecision(str(TENANT), str(FARM), "margin_analysis", True)
    for consent in (revoked, wrong_farm, wrong_purpose):
        assert await ps.load_for_context(db, TENANT, FARM, consent) == {}
        empty = await ps.load(db, TENANT, FARM, consent)
        assert empty.items == () and empty.as_of == now


async def test_reads_check_types_and_refuse_a_naive_clock() -> None:
    db = _db(T0)
    with pytest.raises(PreferenceStoreError, match="BAD_TENANT"):
        await ps.load(db, cast(Any, str(TENANT)), FARM, GRANTED)
    with pytest.raises(PreferenceStoreError, match="BAD_FARM"):
        await ps.load_for_context(db, TENANT, cast(Any, str(FARM)), GRANTED)
    with pytest.raises(PreferenceError, match="BAD_consent"):
        await ps.load(db, TENANT, FARM, cast(Any, None))
    with pytest.raises(PreferenceStoreError, match="NAIVE_TIME"):
        await ps.load(db, TENANT, FARM, GRANTED, datetime(2026, 12, 10))
    with pytest.raises(PreferenceStoreError, match="BAD_TENANT"):
        await ps.erase(db, cast(Any, None), FARM)


# ---- database errors become short codes -----------------------------------------------------


class _Orig(Exception):
    def __init__(self, sqlstate: str | None) -> None:
        super().__init__("secret payload value")
        self.sqlstate = sqlstate


@pytest.mark.parametrize(
    ("state", "code"),
    [
        ("42501", "TENANT_SCOPE"),
        ("23503", "UNKNOWN_FARM"),
        ("23505", "EVENT_ID_CONFLICT"),
        ("23514", "DB_CHECK"),
        ("FM011", "FUTURE_EVENT"),
        ("FM012", "ERASED_EVENT"),
        ("FM013", "CONFIRM_MISMATCH"),
        ("FM021", "ERASE_MISMATCH"),
        ("XX000", "DB_ERROR"),
        (None, "DB_ERROR"),
    ],
)
def test_sqlstates_map_to_short_codes_without_the_driver_message(
    state: str | None, code: str
) -> None:
    err = ps.store_error(DBAPIError("INSERT ...", {"v": "secret"}, _Orig(state)))
    assert isinstance(err, PreferenceStoreError) and err.code == code
    assert "secret" not in str(err) and "INSERT" not in str(err)
