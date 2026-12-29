"""Bounded async dependency probes for PostgreSQL (PostGIS+pgvector) and Valkey."""

from __future__ import annotations

import asyncio
import math
import time
from typing import Literal, Protocol

import anyio
import psycopg
import valkey.asyncio as valkey_async
from pydantic import BaseModel, ConfigDict

ProbeStatus = Literal["OK", "UNAVAILABLE", "TIMEOUT"]


class DependencyCheckResult(BaseModel):
    """Sanitized single dependency probe result (never exposes hostnames/credentials/versions)."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    dependency: Literal["postgres", "valkey"]
    status: ProbeStatus
    latency_ms: float
    detail: str


class ReadinessReport(BaseModel):
    """Aggregated local infrastructure readiness result."""

    model_config = ConfigDict(extra="forbid", frozen=True)

    ready: bool
    checks: list[DependencyCheckResult]


class DependencyProbe(Protocol):
    """Dependency readiness probe contract."""

    async def check_readiness(self) -> ReadinessReport:
        """Probe required local dependencies within bounded deadlines."""

    async def close(self) -> None:
        """Release any held client resources during lifespan shutdown."""


def _probe_postgres_sync(dsn: str, connect_timeout_s: int) -> str:
    pg_dsn = dsn.replace("postgresql+psycopg://", "postgresql://").replace(
        "postgresql+psycopg_async://", "postgresql://"
    )
    with psycopg.connect(pg_dsn, connect_timeout=connect_timeout_s) as conn, conn.cursor() as cur:
        cur.execute("SELECT 1")
        row = cur.fetchone()
        if row != (1,):
            raise RuntimeError("Unexpected probe result")
        cur.execute(
            "SELECT extname FROM pg_extension WHERE extname IN ('postgis', 'vector') ORDER BY extname"
        )
        exts = {str(r[0]) for r in cur.fetchall()}
        missing = {"postgis", "vector"} - exts
        if missing:
            return f"missing extensions: {', '.join(sorted(missing))}"
    return "connected with postgis and vector extensions"


class RealDependencyProbe:
    """Real PostgreSQL + Valkey probe with bounded timeouts and safe error messages."""

    # The route needs no sign-in, and each look opens a database connection (and wakes a sleeping
    # hosted database). A failure is looked at again sooner.
    READY_SECONDS = 10.0
    FAILED_SECONDS = 2.0

    def __init__(self, *, database_url: str, valkey_url: str, timeout_seconds: float) -> None:
        self._database_url = database_url
        self._valkey_url = valkey_url
        self._timeout_seconds = timeout_seconds
        self._valkey_client: valkey_async.Valkey | None = None
        self._looking = asyncio.Lock()
        self._last: tuple[float, ReadinessReport] | None = None

    def _get_valkey_client(self) -> valkey_async.Valkey:
        if self._valkey_client is None:
            self._valkey_client = valkey_async.Valkey.from_url(
                self._valkey_url,
                socket_connect_timeout=self._timeout_seconds,
                socket_timeout=self._timeout_seconds,
            )
        return self._valkey_client

    async def _check_postgres(self) -> DependencyCheckResult:
        started = time.perf_counter()
        connect_timeout_s = max(1, math.ceil(self._timeout_seconds))
        try:
            detail = await asyncio.wait_for(
                anyio.to_thread.run_sync(
                    _probe_postgres_sync, self._database_url, connect_timeout_s
                ),
                timeout=self._timeout_seconds,
            )
            elapsed = round((time.perf_counter() - started) * 1000.0, 2)
            if detail.startswith("missing extensions"):
                return DependencyCheckResult(
                    dependency="postgres",
                    status="UNAVAILABLE",
                    latency_ms=elapsed,
                    detail=detail,
                )
            return DependencyCheckResult(
                dependency="postgres",
                status="OK",
                latency_ms=elapsed,
                detail=detail,
            )
        except TimeoutError:
            elapsed = round((time.perf_counter() - started) * 1000.0, 2)
            return DependencyCheckResult(
                dependency="postgres",
                status="TIMEOUT",
                latency_ms=elapsed,
                detail="postgres readiness probe timed out",
            )
        except Exception:
            elapsed = round((time.perf_counter() - started) * 1000.0, 2)
            return DependencyCheckResult(
                dependency="postgres",
                status="UNAVAILABLE",
                latency_ms=elapsed,
                detail="postgres dependency unavailable",
            )

    async def _check_valkey(self) -> DependencyCheckResult:
        started = time.perf_counter()
        try:
            client = self._get_valkey_client()
            pong = await asyncio.wait_for(client.ping(), timeout=self._timeout_seconds)
            elapsed = round((time.perf_counter() - started) * 1000.0, 2)
            if pong is True:
                return DependencyCheckResult(
                    dependency="valkey",
                    status="OK",
                    latency_ms=elapsed,
                    detail="PING succeeded",
                )
            return DependencyCheckResult(
                dependency="valkey",
                status="UNAVAILABLE",
                latency_ms=elapsed,
                detail="unexpected PING response",
            )
        except TimeoutError:
            elapsed = round((time.perf_counter() - started) * 1000.0, 2)
            return DependencyCheckResult(
                dependency="valkey",
                status="TIMEOUT",
                latency_ms=elapsed,
                detail="valkey readiness probe timed out",
            )
        except Exception:
            elapsed = round((time.perf_counter() - started) * 1000.0, 2)
            return DependencyCheckResult(
                dependency="valkey",
                status="UNAVAILABLE",
                latency_ms=elapsed,
                detail="valkey dependency unavailable",
            )

    async def check_readiness(self) -> ReadinessReport:
        async with self._looking:
            if self._last is not None:
                at, report = self._last
                keep = self.READY_SECONDS if report.ready else self.FAILED_SECONDS
                if time.monotonic() - at < keep:
                    return report
            pg_res, vk_res = await asyncio.gather(self._check_postgres(), self._check_valkey())
            checks = [pg_res, vk_res]
            report = ReadinessReport(ready=all(c.status == "OK" for c in checks), checks=checks)
            self._last = (time.monotonic(), report)
            return report

    async def close(self) -> None:
        if self._valkey_client is not None:
            await self._valkey_client.aclose()
            self._valkey_client = None
