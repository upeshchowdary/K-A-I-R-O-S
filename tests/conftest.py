"""Shared pytest fixtures for AVIO FarmMargin AI Stage 01 foundation."""

from __future__ import annotations

import os
from pathlib import Path

import pytest


@pytest.fixture(scope="session")
def repo_root() -> Path:
    return Path(__file__).resolve().parent.parent


@pytest.fixture(scope="session")
def test_database_url() -> str | None:
    return os.environ.get("FARMMARGIN_TEST_DATABASE_URL")


@pytest.fixture(scope="session")
def test_valkey_url() -> str | None:
    return os.environ.get("FARMMARGIN_TEST_VALKEY_URL")
