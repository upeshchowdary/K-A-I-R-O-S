"""Public AP mandi price report (F04). Government open data: no sign-in and no tenant data."""

from typing import Annotated

from fastapi import APIRouter, Depends, Query, Request, Response
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from farmmargin.application.market_report import (
    RETRY_AFTER_SECONDS,
    InvalidMarketDay,
    MarketReportService,
    MarketReportUnavailable,
)
from farmmargin.core.errors import AppError, ErrorEnvelope

router = APIRouter(tags=["market"])


class MarketReportRow(BaseModel):
    """One mandi-reported price series. Prices are INR per quintal as exact decimal text."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    district: str
    market: str
    id: str
    crop: str
    variety: str | None
    grade: str | None
    min: str | None
    modal: str
    max: str | None


class MarketReportResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    day: str = Field(description="Market day the rows belong to (Asia/Kolkata, YYYY-MM-DD)")
    checked: AwareDatetime = Field(description="When the provider was read")
    rows: list[MarketReportRow]
    rejected: int = Field(ge=0, description="Provider rows that failed validation")


def get_market_reports(request: Request) -> MarketReportService:
    service: MarketReportService = request.app.state.market_reports
    return service


@router.get(
    "/market-report",
    response_model=MarketReportResponse,
    responses={
        400: {"model": ErrorEnvelope, "description": "Malformed, future or too old day"},
        503: {"model": ErrorEnvelope, "description": "Provider unavailable; see Retry-After"},
        500: {"model": ErrorEnvelope},
    },
    summary="Andhra Pradesh mandi prices for one market day (AGMARKNET / DMI via data.gov.in)",
)
async def get_market_report(
    reports: Annotated[MarketReportService, Depends(get_market_reports)],
    day: Annotated[str, Query(description="`current`, or YYYY-MM-DD in the last 40 days")] = "",
) -> Response:
    try:
        body = await reports.report(day)
    except InvalidMarketDay as exc:
        raise AppError(code="INVALID_MARKET_DAY", message=str(exc)) from None
    except MarketReportUnavailable:
        raise AppError(
            code="MARKET_REPORT_UNAVAILABLE",
            message="Market prices cannot be read right now.",
            status_code=503,
            retryable=True,
            retry_after_seconds=RETRY_AFTER_SECONDS,
        ) from None
    # Already validated and serialized once per provider read; do not re-parse it per request.
    return Response(content=body, media_type="application/json")
