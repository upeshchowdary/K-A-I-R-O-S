"""Unit tests for strict Settings validation, redaction, and fail-closed mode gates."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from farmmargin.core.config import load_settings


@pytest.mark.unit
def test_settings_defaults_demo_without_optional_providers(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setenv(
        "DATABASE_URL", "postgresql+psycopg://tester:local_pw@127.0.0.1:15433/farmmargin_test"
    )
    monkeypatch.setenv("VALKEY_URL", "valkey://:local_vk@127.0.0.1:6380/0")
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.delenv("GEMINI_API_KEY", raising=False)

    settings = load_settings(_env_file=None)
    assert settings.mode == "demo"
    assert settings.app_env == "local"
    assert settings.optional_provider_summary()["groq"] == "UNCONFIGURED"
    assert settings.optional_provider_summary()["oidc"] == "UNCONFIGURED"


@pytest.mark.unit
def test_settings_secret_safe_repr_and_str() -> None:
    db_secret = "very_secret_db_password_991"
    vk_secret = "very_secret_vk_password_882"
    groq_secret = "gsk_fake_test_secret_773"
    settings = load_settings(
        _env_file=None,
        database_url=f"postgresql+psycopg://tester:{db_secret}@127.0.0.1:15433/farmmargin_test",
        valkey_url=f"valkey://:{vk_secret}@127.0.0.1:6380/0",
        groq_api_key=groq_secret,
    )
    rendered = f"{settings!r} {settings!s}"
    assert db_secret not in rendered
    assert vk_secret not in rendered
    assert groq_secret not in rendered
    assert "127.0.0.1:15433/farmmargin_test" in rendered


@pytest.mark.unit
@pytest.mark.parametrize("bad_mode", ["pilot", "production", "invalid_mode"])
def test_settings_fail_closed_on_pilot_production_or_invalid_mode(bad_mode: str) -> None:
    with pytest.raises(ValidationError):
        load_settings(
            _env_file=None,
            mode=bad_mode,
            database_url="postgresql+psycopg://tester:pw@127.0.0.1:15433/farmmargin_test",
            valkey_url="valkey://:pw@127.0.0.1:6380/0",
        )


@pytest.mark.unit
def test_settings_fail_closed_on_production_app_env() -> None:
    with pytest.raises(ValidationError):
        load_settings(
            _env_file=None,
            app_env="production",
            mode="demo",
            database_url="postgresql+psycopg://tester:pw@127.0.0.1:15433/farmmargin_test",
            valkey_url="valkey://:pw@127.0.0.1:6380/0",
        )


@pytest.mark.unit
def test_settings_missing_required_config_and_invalid_timeout_rejected(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.delenv("DATABASE_URL", raising=False)
    monkeypatch.delenv("VALKEY_URL", raising=False)
    with pytest.raises(ValidationError):
        load_settings(_env_file=None)

    with pytest.raises(ValidationError):
        load_settings(
            _env_file=None,
            database_url="postgresql+psycopg://tester:pw@127.0.0.1:15433/farmmargin_test",
            valkey_url="valkey://:pw@127.0.0.1:6380/0",
            probe_timeout_seconds=-1.0,
        )


@pytest.mark.unit
def test_settings_validation_error_hides_secret_input() -> None:
    secret_garbage = "secret_token_should_not_echo_12345"
    with pytest.raises(ValidationError) as exc_info:
        load_settings(
            _env_file=None,
            database_url=secret_garbage,
            valkey_url="valkey://:pw@127.0.0.1:6380/0",
        )
    assert secret_garbage not in str(exc_info.value)
