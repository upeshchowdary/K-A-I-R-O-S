"""Regional crop statistics provider (data.gov.in DES district crop production API, GODL)."""

import hashlib
import json
import re
from pathlib import Path
from typing import Annotated, Any, Literal
from urllib.parse import urlencode

import httpx
import yaml
from pydantic import Field, SecretStr

from farmmargin.core.clock import Clock
from farmmargin.core.numeric import StrictModel
from farmmargin.domain.sources.batch import (
    Normalizer,
    ParsedTable,
    PartitionKey,
    RawPayload,
    SourceFetchError,
)
from farmmargin.domain.sources.crop_stats import COLUMNS, CropStatsNormalizer
from farmmargin.domain.sources.manifest import SourceManifest
from farmmargin.infrastructure.providers.http import (
    FetchPolicy,
    FetchRequest,
    Validators,
    check_egress,
    fetch,
)


class DesCropStatsConfig(StrictModel):
    source_id: Annotated[str, Field(pattern=r"^[a-z][a-z0-9_]{2,63}$")]
    base_url: Annotated[str, Field(pattern=r"^https://[^?#]+[^/?#]$")]
    resource_id: str
    state_name: str = "Andhra Pradesh"
    page_limit: int = Field(default=500, ge=1, le=5000)
    # Reviewed meaning of a bare `crop_year` (e.g. 1997). None = ambiguous, rows stay quarantined.
    crop_year_convention: Literal["start_year"] | None = None


def load_des_crop_stats_config(path: Path) -> DesCropStatsConfig:
    return DesCropStatsConfig.model_validate(yaml.safe_load(path.read_text("utf-8")), strict=False)


class DesCropStatsAdapter:
    """Fetch district crop statistics from DES/data.gov.in with pagination & key redaction."""

    conditional_get_across_versions = False

    def __init__(
        self, manifest: SourceManifest, config: DesCropStatsConfig, api_key: SecretStr
    ) -> None:
        if "application/json" not in manifest.media_types:
            raise ValueError("DES crop stats adapter reads JSON only")
        if tuple(f.name for f in manifest.fields) != COLUMNS:
            raise ValueError(f"Manifest fields must be {COLUMNS}")
        check_egress(manifest, f"{config.base_url}/{config.resource_id}")
        self._manifest = manifest
        self._config = config
        self._api_key = api_key
        self._normalizer = CropStatsNormalizer("OFFICIAL_STATISTICS")

    @property
    def manifest(self) -> SourceManifest:
        return self._manifest

    def _partition(self, key: PartitionKey) -> tuple[str, int | None]:
        if key.source_id != self._manifest.source_id:
            raise ValueError("Partition belongs to another source")
        m = re.fullmatch(r"(IN-[A-Z]{2})(?:\.(\d{4}))?", key.partition)
        if m is None:
            raise ValueError(
                "Crop stats partition must be `<STATE_ID>` or `<STATE_ID>.<YYYY>` (e.g. IN-AP)"
            )
        return self._config.state_name, int(m.group(2)) if m.group(2) else None

    def request(self, key: PartitionKey) -> FetchRequest:
        state, year = self._partition(key)
        params: dict[str, str] = {
            "api-key": self._api_key.get_secret_value(),
            "format": "json",
            "limit": str(self._config.page_limit),
            "offset": "0",
            "filters[state_name]": state,
        }
        if year is not None:
            params["filters[crop_year]"] = str(year)
        url = f"{self._config.base_url}/{self._config.resource_id}?{urlencode(params)}"
        return FetchRequest(url=url, conditional_get_across_versions=False)

    async def fetch_payload(
        self,
        client: httpx.AsyncClient,
        key: PartitionKey,
        *,
        clock: Clock,
        previous: Validators | None = None,
        policy: FetchPolicy | None = None,
    ) -> RawPayload:
        state, year = self._partition(key)
        records: list[dict[str, Any]] = []
        offset = 0
        while True:
            params: dict[str, str] = {
                "api-key": self._api_key.get_secret_value(),
                "format": "json",
                "limit": str(self._config.page_limit),
                "offset": str(offset),
                "filters[state_name]": state,
            }
            if year is not None:
                params["filters[crop_year]"] = str(year)
            url = f"{self._config.base_url}/{self._config.resource_id}?{urlencode(params)}"
            page = await fetch(
                client,
                self._manifest,
                FetchRequest(url=url, conditional_get_across_versions=False),
                clock=clock,
                previous=None,
                policy=policy,
            )
            if page.outcome != "CONTENT":
                break
            doc = json.loads(page.content)
            chunk = doc.get("records") or []
            records.extend(chunk)
            total = int(doc.get("total") or len(chunk))
            offset += len(chunk)
            if not chunk or offset >= total:
                break
        body = json.dumps(
            {"state": state, "year": year, "records": records}, sort_keys=True
        ).encode("utf-8")
        return RawPayload(
            outcome="CONTENT",
            content=body,
            sha256=hashlib.sha256(body).hexdigest(),
            media_type="application/json",
            fetched_at=clock.now_utc(),
        )

    def parse(self, payload: RawPayload) -> ParsedTable:
        def _num(val: object) -> str:
            if val is None:
                return ""
            s = str(val).strip()
            return "" if s.upper() in ("", "NA", "-") else s

        try:
            doc = json.loads(payload.content)
            rows = tuple(
                (
                    str(r.get("state_name") or r.get("State_Name") or ""),
                    str(r.get("district_name") or r.get("District_Name") or ""),
                    str(r.get("crop_year") or r.get("Crop_Year") or ""),
                    str(r.get("season") or r.get("Season") or ""),
                    str(r.get("crop") or r.get("Crop") or ""),
                    _num(r.get("area_") if r.get("area_") is not None else r.get("Area")),
                    _num(
                        r.get("production_")
                        if r.get("production_") is not None
                        else r.get("Production")
                    ),
                )
                for r in doc.get("records", [])
            )
        except (ValueError, KeyError, TypeError) as exc:
            raise SourceFetchError("CONTENT_REJECTED", "Unexpected DES crop stats JSON") from exc
        return ParsedTable(columns=COLUMNS, rows=rows)

    def normalizer(self, key: PartitionKey) -> Normalizer:
        state, _ = self._partition(key)
        return self._normalizer.bind(state)
