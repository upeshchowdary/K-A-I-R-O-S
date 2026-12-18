"""data.gov.in (OGD) daily mandi price adapter (CD-P03-02).

Runs only under an ENABLED reviewed manifest and approved mapping tables. The resource ID, the
date filter field and the page size come from reviewed schema discovery, never defaults. One
partition is one local market date. An optional reviewed state scope adds the provider's state
filter and makes partitions `YYYY-MM-DD.<state_id>`, so states can be added later without
changing what a partition means. A response that fills the page may be truncated, so it is
refused rather than published as a complete day.
"""

import re
from collections.abc import Iterable
from datetime import date
from typing import Annotated
from urllib.parse import urlencode

from pydantic import Field, SecretStr

from farmmargin.core.numeric import StrictModel
from farmmargin.domain.sources.batch import (
    AliasMap,
    Normalizer,
    ParsedTable,
    PartitionKey,
    RawPayload,
    SourceFetchError,
)
from farmmargin.domain.sources.manifest import SourceManifest
from farmmargin.domain.sources.market import MarketClosure, MarketNormalizer
from farmmargin.infrastructure.providers.http import FetchRequest, check_egress
from farmmargin.infrastructure.providers.tabular import parse_csv

_UUID = r"^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$"


class OgdStateScope(StrictModel):
    provider_name: Annotated[str, Field(pattern=r"^[A-Za-z][A-Za-z .&()-]{1,63}$")]
    state_id: Annotated[str, Field(pattern=r"^IN-[A-Z]{2}$")]


class OgdRequestConfig(StrictModel):
    base_url: Annotated[str, Field(pattern=r"^https://[^?#]+[^/?#]$")]
    resource_id: Annotated[str, Field(pattern=_UUID)]
    # Provider field id; case-sensitive (the variety-wise resource uses "Arrival_Date").
    date_filter_field: Annotated[str, Field(pattern=r"^[A-Za-z][A-Za-z0-9_]{0,63}$")]
    page_limit: int = Field(gt=1, le=100_000)
    state: OgdStateScope | None = None


class OgdMarketAdapter:
    def __init__(
        self,
        manifest: SourceManifest,
        config: OgdRequestConfig,
        api_key: SecretStr,
        aliases: AliasMap,
        closures: Iterable[MarketClosure],
    ) -> None:
        if "text/csv" not in manifest.media_types:
            raise ValueError("OGD market adapter reads CSV only")
        check_egress(manifest, f"{config.base_url}/{config.resource_id}")
        if not re.fullmatch(r"[A-Za-z0-9]{8,128}", api_key.get_secret_value()):
            raise ValueError("OGD API key has an unexpected shape")
        self._manifest = manifest
        self._config = config
        self._api_key = api_key
        self._normalizer = MarketNormalizer(manifest, aliases, closures)

    @property
    def manifest(self) -> SourceManifest:
        return self._manifest

    def _day(self, key: PartitionKey) -> date:
        if key.source_id != self._manifest.source_id:
            raise ValueError("Partition belongs to another source")
        state = self._config.state
        suffix = "" if state is None else re.escape(f".{state.state_id}")
        if re.fullmatch(rf"\d{{4}}-\d{{2}}-\d{{2}}{suffix}", key.partition) is None:
            raise ValueError("OGD market partitions are ISO local dates (plus the state scope)")
        return date.fromisoformat(key.partition[:10])

    def request(self, key: PartitionKey) -> FetchRequest:
        day = self._day(key)
        rendered = day.isoformat()
        if self._normalizer.schema.date_format == "dd/mm/yyyy":
            rendered = day.strftime("%d/%m/%Y")
        state = self._config.state
        state_filter = {} if state is None else {"filters[State]": state.provider_name}
        query = urlencode(
            {
                "api-key": self._api_key.get_secret_value(),
                "format": "csv",
                "offset": 0,
                "limit": self._config.page_limit,
                f"filters[{self._config.date_filter_field}]": rendered,
                **state_filter,
            }
        )
        return FetchRequest(url=f"{self._config.base_url}/{self._config.resource_id}?{query}")

    def parse(self, payload: RawPayload) -> ParsedTable:
        table = parse_csv(payload)
        if len(table.rows) >= self._config.page_limit:
            raise SourceFetchError("CONTENT_REJECTED", "Result filled the page; may be truncated")
        return table

    def normalizer(self, key: PartitionKey) -> Normalizer:
        state = self._config.state
        return self._normalizer.bind(self._day(key), None if state is None else state.state_id)

    def closed_days(self, market_id: str) -> frozenset[date]:
        return self._normalizer.closed_days(market_id)
