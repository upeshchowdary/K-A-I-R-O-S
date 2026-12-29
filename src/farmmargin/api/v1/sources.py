"""Read-only P03 source manifest & national coverage discovery endpoints (zero secret exposure)."""

from __future__ import annotations

import asyncio
from functools import lru_cache
from pathlib import Path
from typing import Annotated

from fastapi import APIRouter, Depends
from pydantic import BaseModel, ConfigDict

from farmmargin.api.deps import get_trace_id
from farmmargin.core.errors import ErrorEnvelope
from farmmargin.domain.coverage import load_coverage
from farmmargin.domain.sources.manifest import SourceStatus, load_manifest

router = APIRouter(prefix="/sources", tags=["sources"])

_REPO_ROOT = Path(__file__).resolve().parents[4]


class ManifestSummary(BaseModel):
    """Sanitized reviewed manifest summary (license, status, egress hosts; zero credentials)."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    source_id: str
    title: str
    authority: str
    status: SourceStatus
    license_ref: str
    redistribution: str
    egress_hosts: list[str]
    stale_after_seconds: int | None


class ManifestListResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    count: int
    sources: list[ManifestSummary]
    trace_id: str


class CoverageResponse(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True)

    states: dict[str, dict[str, str]]
    trace_id: str


# The files ship with the build and never change while it runs. These routes need no sign-in, so a
# caller must not be able to make the server parse them again and again.
@lru_cache(maxsize=1)
def _manifests() -> tuple[ManifestSummary, ...]:
    items: list[ManifestSummary] = []
    for path in sorted((_REPO_ROOT / "data/manifests").glob("*.yaml")):
        m = load_manifest(path)
        items.append(
            ManifestSummary(
                source_id=m.source_id,
                title=m.title,
                authority=m.authority,
                status=m.status,
                license_ref=m.license_ref,
                redistribution=m.redistribution,
                egress_hosts=list(m.egress_hosts),
                stale_after_seconds=m.stale_after_seconds,
            )
        )
    return tuple(items)


@lru_cache(maxsize=1)
def _coverage() -> dict[str, dict[str, str]]:
    return load_coverage(_REPO_ROOT).status()


@router.get(
    "/manifests",
    response_model=ManifestListResponse,
    responses={500: {"model": ErrorEnvelope}},
    summary="List reviewed P03 external data manifests and licensing attribution",
)
async def list_source_manifests(
    trace_id: Annotated[str, Depends(get_trace_id)],
) -> ManifestListResponse:
    items = await asyncio.to_thread(_manifests)
    return ManifestListResponse(count=len(items), sources=list(items), trace_id=trace_id)


@router.get(
    "/coverage",
    response_model=CoverageResponse,
    responses={500: {"model": ErrorEnvelope}},
    summary="Inspect Indian state coverage status across market, weather, and location pipelines",
)
async def get_source_coverage(
    trace_id: Annotated[str, Depends(get_trace_id)],
) -> CoverageResponse:
    return CoverageResponse(states=await asyncio.to_thread(_coverage), trace_id=trace_id)
