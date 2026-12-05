"""Unit and property tests for test DB/Valkey isolation guards."""

from __future__ import annotations

import pytest
from hypothesis import given
from hypothesis import strategies as st

from farmmargin.infrastructure.db_guard import (
    UnsafeTestTargetError,
    assert_safe_test_database_url,
    assert_safe_test_valkey_url,
)


@pytest.mark.unit
@pytest.mark.parametrize(
    "bad_url",
    [
        "",
        "sqlite:///./test.db",
        "sqlite+aiosqlite:///:memory:",
        "postgresql+psycopg://user:pass@127.0.0.1:5432/farmmargin_dev",
        "postgresql+psycopg://user:pass@127.0.0.1:5432/postgres",
        "postgresql+psycopg://user:pass@prod.example.com:5432/farmmargin_test",
    ],
)
def test_unsafe_test_database_urls_rejected(bad_url: str) -> None:
    with pytest.raises(UnsafeTestTargetError):
        assert_safe_test_database_url(bad_url)


@pytest.mark.unit
def test_safe_test_database_and_valkey_urls_accepted() -> None:
    pg = "postgresql+psycopg://farmmargin_test:pw@127.0.0.1:5433/farmmargin_test"
    vk = "valkey://:pw@127.0.0.1:6380/0"
    assert assert_safe_test_database_url(pg) == pg
    assert assert_safe_test_valkey_url(vk) == vk


@pytest.mark.unit
@pytest.mark.parametrize(
    "bad_valkey",
    [
        "",
        "redis://127.0.0.1:6379/0",
        "valkey://remote.host.internal:6379/0",
    ],
)
def test_unsafe_valkey_urls_rejected(bad_valkey: str) -> None:
    with pytest.raises(UnsafeTestTargetError):
        assert_safe_test_valkey_url(bad_valkey)


@pytest.mark.property
@given(
    db_name=st.from_regex(r"[a-z][a-z0-9_]{1,16}_test", fullmatch=True),
    host=st.sampled_from(["127.0.0.1", "localhost", "db-test"]),
)
def test_property_safe_test_db_names_on_local_hosts_accepted(db_name: str, host: str) -> None:
    url = f"postgresql+psycopg://tester:pw@{host}:5433/{db_name}"
    assert assert_safe_test_database_url(url) == url
