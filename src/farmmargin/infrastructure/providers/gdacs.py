"""GDACS cyclone, flood, and drought disaster event intelligence adapter (ADR-0006).

Fetches public India disaster alerts from `www.gdacs.org/gdacsapi`. Events are explicitly
flagged `is_official_government_warning=False` and serve as disaster intelligence alongside
ECMWF/GFS/Open-Meteo forecasts (IMD is superseded per ADR-0006).
"""

import json
import re
from collections.abc import Mapping
from datetime import UTC, date, datetime
from pathlib import Path
from typing import Annotated, Any
from urllib.parse import urlencode

import yaml
from pydantic import Field

from farmmargin.core.numeric import StrictModel, exact_decimal
from farmmargin.domain.sources.batch import (
    CanonicalRecord,
    Normalizer,
    ParsedTable,
    PartitionKey,
    RawPayload,
    RowError,
    SourceFetchError,
)
from farmmargin.domain.sources.manifest import SourceManifest
from farmmargin.infrastructure.providers.http import FetchRequest, check_egress

COLUMNS = (
    "event_type",
    "event_id",
    "episode_id",
    "alert_level",
    "from_date",
    "to_date",
    "modified_at",
    "severity_value",
    "severity_unit",
    "country",
    "is_current",
    "centroid_lat",
    "centroid_lon",
    "name",
)


class GdacsConfig(StrictModel):
    source_id: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{2,63}$")]
    base_url: Annotated[str, Field(pattern=r"^https://[^?#]+[^/?#]$")]
    event_types: tuple[str, ...] = ("TC", "FL", "DR")
    country: str = "India"


def load_gdacs_config(path: Path) -> GdacsConfig:
    raw = yaml.safe_load(path.read_text("utf-8"))
    if isinstance(raw.get("event_types"), list):
        raw["event_types"] = tuple(raw["event_types"])
    return GdacsConfig.model_validate(raw, strict=False)


def _gdacs_dt(text: str) -> datetime:
    dt = datetime.fromisoformat(text)
    return dt.replace(tzinfo=UTC) if dt.tzinfo is None else dt.astimezone(UTC)


class GdacsNormalizer:
    def bind(self, country: str) -> Normalizer:
        def normalize(cells: Mapping[str, str | None], row_number: int) -> CanonicalRecord:
            ev_type = cells.get("event_type") or ""
            ev_id = cells.get("event_id") or ""
            ep_id = cells.get("episode_id") or ""
            alert = cells.get("alert_level") or ""
            if alert not in ("Green", "Orange", "Red"):
                raise RowError("INVALID_VALUE", f"Unexpected GDACS alert level {alert!r}")
            from_dt = _gdacs_dt(cells.get("from_date") or "")
            to_dt = _gdacs_dt(cells.get("to_date") or "")
            mod_dt = _gdacs_dt(cells.get("modified_at") or "")
            if to_dt < from_dt:
                raise RowError("INVALID_VALUE", "GDACS event ends before start")
            sev_val = cells.get("severity_value")
            sev_unit = cells.get("severity_unit")
            missing: dict[str, str] = {}
            if sev_val is None:
                missing["severity_value"] = "NOT_REPORTED"
            if sev_unit is None:
                missing["severity_unit"] = "NOT_REPORTED"
            lat = cells.get("centroid_lat")
            lon = cells.get("centroid_lon")
            if lat is None:
                missing["centroid_lat"] = "NOT_REPORTED"
            if lon is None:
                missing["centroid_lon"] = "NOT_REPORTED"
            values: dict[str, str | None] = {
                "alert_level": alert,
                "centroid_lat": format(exact_decimal(lat), "f") if lat is not None else None,
                "centroid_lon": format(exact_decimal(lon), "f") if lon is not None else None,
                "country": cells.get("country") or country,
                "episode_id": ep_id,
                "event_id": ev_id,
                "event_type": ev_type,
                "from_date": from_dt.isoformat(),
                "is_current": str(cells.get("is_current") or "false").lower(),
                "is_official_government_warning": "false",
                "name": cells.get("name") or f"{ev_type}-{ev_id}",
                "severity_unit": sev_unit,
                "severity_value": format(exact_decimal(sev_val), "f") if sev_val else None,
                "to_date": to_dt.isoformat(),
            }
            return CanonicalRecord.model_validate(
                dict(
                    natural_key=(ev_type, ev_id, ep_id),
                    values=tuple(sorted(values.items())),
                    missing=tuple(sorted(missing.items())),
                    effective_at=from_dt,
                    source_published_at=mod_dt,
                )
            )

        return normalize


class GdacsAdapter:
    def __init__(self, manifest: SourceManifest, config: GdacsConfig) -> None:
        if "application/json" not in manifest.media_types:
            raise ValueError("GDACS adapter reads JSON only")
        if tuple(f.name for f in manifest.fields) != COLUMNS:
            raise ValueError(f"Manifest fields must be {COLUMNS}")
        check_egress(manifest, config.base_url)
        self._manifest = manifest
        self._config = config
        self._normalizer = GdacsNormalizer()

    @property
    def manifest(self) -> SourceManifest:
        return self._manifest

    def request(self, key: PartitionKey) -> FetchRequest:
        if key.source_id != self._manifest.source_id:
            raise ValueError("Partition belongs to another source")
        if re.fullmatch(r"\d{4}-\d{2}-\d{2}\.IN", key.partition) is None:
            raise ValueError("GDACS partition must be YYYY-MM-DD.IN")
        date.fromisoformat(key.partition[:10])
        query = urlencode(
            {
                "eventlist": ",".join(self._config.event_types),
                "country": self._config.country,
            }
        )
        return FetchRequest(url=f"{self._config.base_url}?{query}")

    def parse(self, payload: RawPayload) -> ParsedTable:
        try:
            doc = json.loads(payload.content)
            features: list[dict[str, Any]] = doc.get("features", [])
            rows: list[tuple[str, ...]] = []
            for feat in features:
                props = feat["properties"]
                coords = (feat.get("geometry") or {}).get("coordinates") or [None, None]
                sev = props.get("severitydata") or {}
                rows.append(
                    (
                        str(props["eventtype"]),
                        str(props["eventid"]),
                        str(props["episodeid"]),
                        str(props["alertlevel"]),
                        str(props["fromdate"]),
                        str(props["todate"]),
                        str(props.get("datemodified") or props["fromdate"]),
                        "" if sev.get("severity") is None else str(sev["severity"]),
                        "" if not sev.get("severityunit") else str(sev["severityunit"]),
                        str(props.get("country") or self._config.country),
                        str(props.get("iscurrent") or "false"),
                        "" if coords[1] is None else str(coords[1]),
                        "" if coords[0] is None else str(coords[0]),
                        str(props.get("name") or props["eventtype"]),
                    )
                )
        except (ValueError, KeyError, TypeError, IndexError) as exc:
            raise SourceFetchError("CONTENT_REJECTED", "Unexpected GDACS payload") from exc
        return ParsedTable(columns=COLUMNS, rows=tuple(rows))

    def normalizer(self, key: PartitionKey) -> Normalizer:
        return self._normalizer.bind(self._config.country)
