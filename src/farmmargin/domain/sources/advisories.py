"""KAIROS-derived agricultural weather risk advisories (ADR-0006, pure domain).

IMD is superseded per ADR-0006. Advisories produced here come deterministically from verified
multi-source meteorological thresholds (ECMWF IFS/AIFS, NOAA GFS, Open-Meteo, NASA POWER,
CHIRPS v3, GDACS) and ALWAYS carry `issuer="KAIROS"` and `is_official_government_warning=False`.
They are NEVER presented as official government weather warnings.
"""

from datetime import datetime, timedelta
from decimal import Decimal

from farmmargin.core.numeric import StrictModel
from farmmargin.domain.sources.weather import AdvisorySeverity, WeatherRiskAdvisory


class WeatherRiskInput(StrictModel):
    district_id: str
    issued_at: datetime
    valid_from: datetime
    valid_until: datetime
    forecast_precip_24h_mm: Decimal | None = None
    forecast_wind_gust_ms: Decimal | None = None
    forecast_tmax_c: Decimal | None = None
    forecast_tmin_c: Decimal | None = None
    consecutive_dry_days: int | None = None
    gdacs_max_alert: str | None = None  # "Green" | "Orange" | "Red"
    sources: tuple[str, ...]


def derive_advisories(signal: WeatherRiskInput) -> tuple[WeatherRiskAdvisory, ...]:
    """Generate deterministic non-governmental advisories from observed/forecast signals."""
    if not signal.sources:
        raise ValueError("Advisories require explicit contributing source IDs")
    out: list[WeatherRiskAdvisory] = []

    def emit(hazard: str, severity: AdvisorySeverity, summary: str) -> None:
        out.append(
            WeatherRiskAdvisory(
                district_id=signal.district_id,
                hazard=hazard,
                severity=severity,
                sources=signal.sources,
                summary=summary,
                issued_at=signal.issued_at,
                valid_from=signal.valid_from,
                valid_until=signal.valid_until,
            )
        )

    if signal.forecast_precip_24h_mm is not None and signal.forecast_precip_24h_mm >= Decimal(
        "64.5"
    ):
        sev: AdvisorySeverity = (
            "EXTREME"
            if signal.forecast_precip_24h_mm >= Decimal("204.5")
            else "HIGH"
            if signal.forecast_precip_24h_mm >= Decimal("115.6")
            else "MODERATE"
        )
        emit(
            "heavy_rainfall_risk",
            sev,
            f"KAIROS-derived heavy rainfall threshold ({signal.forecast_precip_24h_mm} mm/24h); "
            "not an official government warning.",
        )

    if signal.forecast_wind_gust_ms is not None and signal.forecast_wind_gust_ms >= Decimal("12"):
        sev_w: AdvisorySeverity = (
            "EXTREME"
            if signal.forecast_wind_gust_ms >= Decimal("24")
            else "HIGH"
            if signal.forecast_wind_gust_ms >= Decimal("17")
            else "MODERATE"
        )
        emit(
            "high_wind_spray_lodging_risk",
            sev_w,
            f"KAIROS-derived wind gust threshold ({signal.forecast_wind_gust_ms} m/s); "
            "avoid spraying and secure vulnerable crops. Not an official government warning.",
        )

    if signal.forecast_tmax_c is not None and signal.forecast_tmax_c >= Decimal("40"):
        sev_h: AdvisorySeverity = "HIGH" if signal.forecast_tmax_c >= Decimal("44") else "MODERATE"
        emit(
            "heat_stress_risk",
            sev_h,
            f"KAIROS-derived heat stress threshold ({signal.forecast_tmax_c} degC); "
            "not an official government warning.",
        )

    if signal.consecutive_dry_days is not None and signal.consecutive_dry_days >= 14:
        sev_d: AdvisorySeverity = "HIGH" if signal.consecutive_dry_days >= 21 else "MODERATE"
        emit(
            "dry_spell_moisture_stress",
            sev_d,
            f"KAIROS-derived dry spell indicator ({signal.consecutive_dry_days} dry days); "
            "not an official government warning.",
        )

    if signal.gdacs_max_alert in ("Orange", "Red"):
        sev_g: AdvisorySeverity = "EXTREME" if signal.gdacs_max_alert == "Red" else "HIGH"
        emit(
            "gdacs_disaster_alert",
            sev_g,
            f"KAIROS-relayed GDACS {signal.gdacs_max_alert} disaster event intelligence; "
            "not an official Indian government warning.",
        )

    return tuple(out)


def default_window(issued_at: datetime, hours: int = 24) -> tuple[datetime, datetime]:
    return issued_at, issued_at + timedelta(hours=hours)
