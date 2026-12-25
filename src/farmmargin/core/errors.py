"""Safe typed error envelope matching docs/MASTER_SPEC.md §5.2."""

from __future__ import annotations

from pydantic import BaseModel, ConfigDict, Field


class FieldErrorDetail(BaseModel):
    """Sanitized field-level validation issue without raw input echo."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    field: str = Field(min_length=1, max_length=128)
    code: str = Field(min_length=1, max_length=64)
    message: str = Field(min_length=1, max_length=256)


class ErrorBody(BaseModel):
    """Inner error structure per MASTER_SPEC §5.2."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    code: str = Field(min_length=1, max_length=64)
    message: str = Field(min_length=1, max_length=256)
    retryable: bool = False
    field_errors: list[FieldErrorDetail] = Field(default_factory=list)
    trace_id: str = Field(min_length=8, max_length=64)


class ErrorEnvelope(BaseModel):
    """Canonical error response envelope."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    error: ErrorBody


class AppError(Exception):
    """Sanitized application error mapped safely to ErrorEnvelope."""

    def __init__(
        self,
        *,
        code: str,
        message: str,
        status_code: int = 400,
        retryable: bool = False,
        field_errors: list[FieldErrorDetail] | None = None,
        retry_after_seconds: int | None = None,
    ) -> None:
        super().__init__(message)
        self.code = code
        self.message = message
        self.status_code = status_code
        self.retryable = retryable
        self.field_errors = field_errors or []
        self.retry_after_seconds = retry_after_seconds


def build_error_envelope(
    *,
    code: str,
    message: str,
    trace_id: str,
    retryable: bool = False,
    field_errors: list[FieldErrorDetail] | None = None,
) -> ErrorEnvelope:
    """Construct a validated safe error envelope."""
    return ErrorEnvelope(
        error=ErrorBody(
            code=code,
            message=message[:256],
            retryable=retryable,
            field_errors=field_errors or [],
            trace_id=trace_id,
        )
    )
