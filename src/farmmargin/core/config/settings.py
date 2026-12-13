"""Strict typed settings loader with secret-safe representation and fail-closed mode gates."""

from __future__ import annotations

from pathlib import Path
from typing import Literal
from urllib.parse import urlparse

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

AppEnv = Literal["local", "test", "staging", "production"]
FarmMarginMode = Literal["demo", "pilot", "production"]
LogLevel = Literal["DEBUG", "INFO", "WARNING", "ERROR"]

_ALLOWED_PG_SCHEMES = frozenset({"postgresql", "postgresql+psycopg", "postgresql+psycopg_async"})
# redis:// and rediss:// are the same wire protocol (Render hands out redis:// for its Valkey-compatible store).
_ALLOWED_VALKEY_SCHEMES = frozenset({"valkey", "valkeys", "redis", "rediss"})
_ALLOWED_LOCAL_HOSTS = frozenset(
    {"127.0.0.1", "localhost", "::1", "db", "db-test", "cache", "cache-test"}
)


def redact_url(raw_url: str | None) -> str:
    """Return scheme/host/path summary with credentials stripped for safe logging."""
    if not raw_url:
        return "<unset>"
    parsed = urlparse(raw_url.strip())
    host = parsed.hostname or "<unknown-host>"
    port = f":{parsed.port}" if parsed.port else ""
    path = parsed.path or ""
    return f"{parsed.scheme}://{host}{port}{path}"


class Settings(BaseSettings):
    """Strict Stage 01 bootstrap settings.

    Precedence: explicit constructor kwargs -> process environment -> local `.env` file.
    `pilot` and `production` modes fail closed until Codex completes security/OIDC/RLS gates.
    """

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
        hide_input_in_errors=True,
        populate_by_name=True,
    )

    app_env: AppEnv = Field(default="local", validation_alias="APP_ENV")
    mode: FarmMarginMode = Field(default="demo", validation_alias="FARMMARGIN_MODE")
    service_name: str = Field(
        default="farmmargin-api", validation_alias="SERVICE_NAME", min_length=1, max_length=64
    )
    log_level: LogLevel = Field(default="INFO", validation_alias="LOG_LEVEL")
    otel_enabled: bool = Field(default=True, validation_alias="OTEL_ENABLED")
    expose_local_docs: bool = Field(default=True, validation_alias="EXPOSE_LOCAL_DOCS")

    artifact_master_key: SecretStr | None = None
    oidc_jwks_file: Path | None = None

    @model_validator(mode="after")
    def validate_local_identity(self) -> Settings:
        values = (self.oidc_issuer, self.oidc_audience, self.oidc_jwks_file)
        if self.oidc_jwks_file is not None and (
            not all(values) or self.app_env not in {"local", "test"} or self.mode != "demo"
        ):
            raise ValueError("Local identity requires demo mode and a complete trust configuration")
        return self

    database_url: SecretStr = Field(validation_alias="DATABASE_URL")
    valkey_url: SecretStr = Field(validation_alias="VALKEY_URL")
    # Separate login for source ingestion only (role farmmargin_ingest); the ingestion transaction
    # refuses any other login at runtime, so the app login can never publish source data.
    ingest_database_url: SecretStr | None = Field(
        default=None, validation_alias="FARMMARGIN_INGEST_DATABASE_URL"
    )
    object_store_root: Path = Field(
        default=Path("./artifacts/object_store"),
        validation_alias="OBJECT_STORE_ROOT",
    )
    # Farm image uploads (MASTER_SPEC §10.1 local example limits: 10 MB, 20 MP decoded).
    media_max_bytes: int = Field(
        default=10 * 1024 * 1024, validation_alias="MEDIA_MAX_BYTES", ge=1024, le=50 * 1024 * 1024
    )
    media_max_pixels: int = Field(
        default=20_000_000, validation_alias="MEDIA_MAX_PIXELS", ge=307_200, le=50_000_000
    )
    # Optional OCR engine (MASTER_SPEC §10.3). `paddle` needs the `ocr` extra and pinned model files
    # under OCR_MODEL_DIR; weights are fetched only when OCR_ALLOW_MODEL_DOWNLOAD is set (local/test).
    ocr_engine: Literal["none", "paddle"] = Field(default="none", validation_alias="OCR_ENGINE")
    ocr_model_dir: Path = Field(
        default=Path("./artifacts/ocr_models"), validation_alias="OCR_MODEL_DIR"
    )
    ocr_allow_model_download: bool = Field(
        default=False, validation_alias="OCR_ALLOW_MODEL_DOWNLOAD"
    )
    ocr_max_characters: int = Field(
        default=20_000, validation_alias="OCR_MAX_CHARACTERS", ge=100, le=100_000
    )
    probe_timeout_seconds: float = Field(
        default=2.0,
        validation_alias="PROBE_TIMEOUT_SECONDS",
        gt=0.05,
        le=30.0,
    )

    # Optional / reserved provider configuration (never required for Stage 01 startup)
    oidc_issuer: str | None = Field(default=None, validation_alias="OIDC_ISSUER")
    oidc_audience: str | None = Field(default=None, validation_alias="OIDC_AUDIENCE")
    llm_local_url: str | None = Field(default=None, validation_alias="LLM_LOCAL_URL")
    groq_api_key: SecretStr | None = Field(default=None, validation_alias="GROQ_API_KEY")
    gemini_api_key: SecretStr | None = Field(default=None, validation_alias="GEMINI_API_KEY")
    openrouter_api_key: SecretStr | None = Field(
        default=None, validation_alias="OPENROUTER_API_KEY"
    )
    cors_allowed_origins: str = Field(default="", validation_alias="CORS_ALLOWED_ORIGINS")
    ogd_api_key: SecretStr | None = Field(default=None, validation_alias="OGD_API_KEY")
    ogd_resource_id: str | None = Field(default=None, validation_alias="OGD_RESOURCE_ID")

    @model_validator(mode="after")
    def _ocr_download_local_only(self) -> Settings:
        if self.ocr_allow_model_download and (
            self.app_env not in {"local", "test"} or self.mode != "demo"
        ):
            raise ValueError("OCR model downloads are allowed only in local/test demo mode")
        return self

    @field_validator("database_url", "ingest_database_url")
    @classmethod
    def _validate_database_url(cls, value: SecretStr | None) -> SecretStr | None:
        if value is None:
            return None
        raw = value.get_secret_value().strip()
        if not raw:
            raise ValueError("Database URLs must not be empty")
        parsed = urlparse(raw)
        if parsed.scheme not in _ALLOWED_PG_SCHEMES:
            raise ValueError("Database URLs must use a PostgreSQL scheme")
        if not parsed.hostname or not parsed.path.lstrip("/"):
            raise ValueError("Database URLs must include hostname and database name")
        return SecretStr(raw)

    @field_validator("cors_allowed_origins")
    @classmethod
    def _validate_cors_origins(cls, value: str) -> str:
        """Comma-separated exact origins; no wildcard, no path, https unless loopback."""
        for origin in (o.strip() for o in value.split(",") if o.strip()):
            parsed = urlparse(origin)
            loopback = (parsed.hostname or "") in {"localhost", "127.0.0.1"}
            if (
                origin == "*"
                or parsed.scheme not in {"http", "https"}
                or not parsed.hostname
                or (
                    parsed.path not in {"", "/"}
                    and origin.rstrip("/") != f"{parsed.scheme}://{parsed.netloc}"
                )
                or parsed.query
                or parsed.fragment
                or (parsed.scheme == "http" and not loopback)
            ):
                raise ValueError(
                    "CORS_ALLOWED_ORIGINS needs exact https origins, no wildcard or path"
                )
        return value

    @property
    def cors_origins(self) -> tuple[str, ...]:
        return tuple(
            dict.fromkeys(
                o.strip().rstrip("/") for o in self.cors_allowed_origins.split(",") if o.strip()
            )
        )

    @field_validator("valkey_url")
    @classmethod
    def _validate_valkey_url(cls, value: SecretStr) -> SecretStr:
        raw = value.get_secret_value().strip()
        if not raw:
            raise ValueError("VALKEY_URL must not be empty")
        parsed = urlparse(raw)
        if parsed.scheme not in _ALLOWED_VALKEY_SCHEMES:
            raise ValueError("VALKEY_URL must use valkey://, valkeys://, redis:// or rediss://")
        if not parsed.hostname:
            raise ValueError("VALKEY_URL must include hostname")
        return SecretStr(raw)

    @model_validator(mode="after")
    def _enforce_stage01_mode_gate(self) -> Settings:
        if self.mode in {"pilot", "production"} or self.app_env == "production":
            raise ValueError(
                "Stage 01 bootstrap refuses pilot/production startup until OIDC, consent, "
                "tenant RLS, and release gates are implemented; use FARMMARGIN_MODE=demo."
            )
        if self.app_env == "local" and self.mode == "demo":
            db_host = (urlparse(self.database_url.get_secret_value()).hostname or "").lower()
            vk_host = (urlparse(self.valkey_url.get_secret_value()).hostname or "").lower()
            ingest = self.ingest_database_url.get_secret_value() if self.ingest_database_url else ""
            ig_host = (urlparse(ingest).hostname or "localhost").lower()
            if not {db_host, vk_host, ig_host} <= _ALLOWED_LOCAL_HOSTS:
                raise ValueError(
                    "Local demo mode restricts database and Valkey URLs to local/compose hosts."
                )
        return self

    def optional_provider_summary(self) -> dict[str, str]:
        """Return redacted availability status for optional deferred providers."""
        return {
            "oidc": "CONFIGURED"
            if self.oidc_issuer and self.oidc_audience and self.oidc_jwks_file
            else "UNCONFIGURED",
            "llm_local": "CONFIGURED" if self.llm_local_url else "UNCONFIGURED",
            "groq": "CONFIGURED" if self.groq_api_key else "UNCONFIGURED",
            "gemini": "CONFIGURED" if self.gemini_api_key else "UNCONFIGURED",
            "openrouter": "CONFIGURED" if self.openrouter_api_key else "UNCONFIGURED",
            "ogd": "CONFIGURED" if self.ogd_api_key and self.ogd_resource_id else "UNCONFIGURED",
            "ingest_db": "CONFIGURED" if self.ingest_database_url else "UNCONFIGURED",
        }

    def __repr__(self) -> str:
        return (
            f"Settings(app_env={self.app_env!r}, mode={self.mode!r}, "
            f"service_name={self.service_name!r}, "
            f"database={redact_url(self.database_url.get_secret_value())!r}, "
            f"valkey={redact_url(self.valkey_url.get_secret_value())!r})"
        )

    def __str__(self) -> str:
        return self.__repr__()


def load_settings(**overrides: object) -> Settings:
    """Load and validate Settings strictly at application startup."""
    return Settings(**overrides)  # type: ignore[arg-type]
