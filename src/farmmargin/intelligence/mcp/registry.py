"""Curated tool registry for the scoped MCP facade (MASTER_SPEC 7.6).

Arguments are typed IDs, dates and bounded values, never free commands. The caller never supplies a
tenant: the facade resolves the actor server-side, so no spec has a tenant argument.
"""

from __future__ import annotations

import re
from dataclasses import dataclass
from enum import StrEnum
from hashlib import sha256

from farmmargin.intelligence.context.builder import canonical_json

ID_RE = re.compile(r"^[A-Za-z0-9_.:-]{1,64}$")
KEY_RE = re.compile(r"^[a-z][a-z0-9_]{0,39}$")
CURSOR_RE = re.compile(r"^[A-Za-z0-9_=-]{1,128}$")
MAX_TEXT = 500
MAX_OBJECT_KEYS = 20
MAX_OBJECT_STR = 200
MAX_LIST = 20
MAX_RANGE_DAYS = 366


class ArgType(StrEnum):
    ID = "ID"
    ID_LIST = "ID_LIST"
    DATE = "DATE"
    DATE_RANGE = "DATE_RANGE"  # "YYYY-MM-DD/YYYY-MM-DD", start <= end, at most 366 days
    INT = "INT"
    ENUM = "ENUM"
    CURSOR = "CURSOR"
    TEXT = "TEXT"  # bounded free text; it is data, never an instruction
    OBJECT = "OBJECT"  # flat map of safe keys to str/int/bool/None; floats are refused (money)


class Kind(StrEnum):
    READ = "READ"
    PREVIEW = "PREVIEW"  # computes a proposal, mutates nothing
    JOB = "JOB"  # returns a job id; heavy work runs elsewhere
    WRITE = "WRITE"  # disabled unless explicitly enabled; never offered to a model


@dataclass(frozen=True)
class Arg:
    name: str
    type: ArgType
    required: bool = True
    choices: tuple[str, ...] = ()
    low: int = 1
    high: int = 1


@dataclass(frozen=True)
class ToolSpec:
    name: str
    namespace: str
    scope: str
    kind: Kind
    args: tuple[Arg, ...]
    deadline_s: float = 5.0
    max_output_bytes: int = 64_000
    untrusted_output: bool = (
        False  # retrieved or extracted text that may carry injected instructions
    )
    model_visible: bool = True


def _id(n: str, required: bool = True) -> Arg:
    return Arg(n, ArgType.ID, required)


def _t(
    name: str, ns: str, scope: str, kind: Kind, *args: Arg, deadline_s: float = 5.0,
    untrusted: bool = False, model_visible: bool = True,
) -> ToolSpec:  # fmt: skip
    return ToolSpec(name, ns, scope, kind, args, deadline_s, untrusted_output=untrusted,
                    model_visible=model_visible)  # fmt: skip


_R, _P, _J, _W = Kind.READ, Kind.PREVIEW, Kind.JOB, Kind.WRITE
_DATE = ArgType.DATE
_RANGE = ArgType.DATE_RANGE
_obj = ArgType.OBJECT

REGISTRY: tuple[ToolSpec, ...] = (
    _t("get_farm_snapshot", "farm-state-mcp", "farm:read", _R, _id("farm_id"), Arg("as_of", _DATE)),
    _t("list_observations", "farm-state-mcp", "farm:read", _R, _id("field_id"),
       Arg("range", _RANGE), Arg("cursor", ArgType.CURSOR, False)),
    _t("preview_event", "farm-state-mcp", "farm:preview", _P, Arg("event", _obj)),
    _t("get_forecast", "weather-geo-mcp", "farm:read", _R, _id("field_id"),
       Arg("horizon", ArgType.INT, low=1, high=16)),
    _t("get_field_indices", "weather-geo-mcp", "farm:read", _R, _id("field_id"),
       Arg("date_range", _RANGE)),
    _t("get_warning_status", "weather-geo-mcp", "farm:read", _R, _id("field_id")),
    _t("get_mandi_prices", "market-mcp", "market:read", _R, _id("crop_id"), _id("market_id"),
       Arg("dates", _RANGE), _id("variety_id", False)),
    _t("forecast_price", "market-mcp", "market:read", _R, _id("series_id"),
       Arg("horizon", ArgType.INT, low=1, high=90), Arg("as_of", _DATE), deadline_s=15.0),
    _t("get_harvest_options", "market-mcp", "market:read", _R, _id("decision_id")),
    _t("retrieve_guidance", "agronomy-mcp", "farm:read", _R, _id("crop_id"), _id("stage"),
       Arg("issue", ArgType.TEXT), _id("region"), untrusted=True, deadline_s=15.0),
    _t("triage_image", "agronomy-mcp", "farm:job", _J, _id("artifact_id"), _id("crop_id")),
    _t("run_crop_scenario", "agronomy-mcp", "farm:job", _J, _id("scenario_id")),
    _t("get_margin", "finance-mcp", "ledger:read", _R, _id("season_id"), _id("basis"),
       Arg("as_of", _DATE)),
    _t("compare_margin", "finance-mcp", "ledger:read", _R, Arg("scenario_ids", ArgType.ID_LIST)),
    _t("get_cashflow", "finance-mcp", "ledger:read", _R, _id("season_id")),
    _t("verify_label", "procurement-mcp", "purchase:read", _R, _id("product_id"), _id("crop_id"),
       _id("stage"), Arg("as_of", _DATE)),
    _t("compare_quotes", "procurement-mcp", "purchase:read", _R, _id("rfq_id")),
    _t("preview_rfq", "procurement-mcp", "purchase:preview", _P, Arg("request", _obj)),
    _t("check_purchase", "procurement-mcp", "purchase:read", _R, _id("purchase_id")),
    _t("get_group", "collective-mcp", "collective:read", _R, _id("group_id")),
    _t("propose_collective_order", "collective-mcp", "collective:preview", _P, _id("group_id"),
       Arg("constraints", _obj)),
    _t("list_offers", "collective-mcp", "collective:read", _R, _id("rfq_id")),
    _t("find_schemes", "schemes-mcp", "schemes:read", _R, _id("state"), _id("crop_id")),
    _t("evaluate_eligibility", "schemes-mcp", "schemes:read", _R, _id("scheme_version_id"),
       Arg("facts", _obj)),
    _t("get_prediction", "prediction-mcp", "prediction:read", _R, _id("entity_id"), _id("target"),
       Arg("horizon", ArgType.INT, low=1, high=365), Arg("as_of", _DATE)),
    _t("get_model_support", "prediction-mcp", "prediction:read", _R, _id("crop_id"), _id("region")),
    _t("compare_scenarios", "optimization-mcp", "simulation:preview", _P, _id("farm_id"),
       Arg("constraints", _obj), Arg("scenario_ids", ArgType.ID_LIST)),
    _t("get_job_result", "optimization-mcp", "simulation:preview", _R, _id("job_id")),
    _t("search_evidence", "knowledge-mcp", "knowledge:read", _R, Arg("query", ArgType.TEXT),
       _id("crop_id"), _id("stage"), _id("region"), untrusted=True, deadline_s=15.0),
    _t("get_evidence", "knowledge-mcp", "knowledge:read", _R, _id("evidence_id"), untrusted=True),
    _t("get_cohort_estimate", "knowledge-mcp", "knowledge:read", _R, _id("estimate_id")),
    _t("extract_document", "document-mcp", "document:job", _J, _id("artifact_id"),
       Arg("document_type", ArgType.ID)),
    _t("get_extraction", "document-mcp", "document:job", _R, _id("job_id"), untrusted=True),
    _t("get_preferences", "farm-memory-mcp", "memory:read", _R, _id("farm_id")),
    _t("get_confirmed_facts", "farm-memory-mcp", "memory:read", _R, _id("farm_id"),
       Arg("keys", ArgType.ID_LIST)),
    _t("preview_action", "execution-mcp", "action:preview", _P, Arg("action", _obj)),
    _t("get_action_status", "execution-mcp", "action:read", _R, _id("action_id")),
    _t("execute_approved_action", "execution-mcp", "action:execute", _W, _id("action_id"),
       model_visible=False),
    _t("compare_baseline", "outcomes-mcp", "outcome:read", _R, _id("season_id")),
    _t("preview_outcome", "outcomes-mcp", "outcome:preview", _P, _id("action_id"),
       Arg("evidence_ids", ArgType.ID_LIST)),
    _t("record_verified_outcome", "outcomes-mcp", "outcome:write", _W, _id("action_id"),
       Arg("evidence_ids", ArgType.ID_LIST), model_visible=False),
)  # fmt: skip

SPECS: dict[str, ToolSpec] = {s.name: s for s in REGISTRY}
if len(SPECS) != len(REGISTRY):
    raise RuntimeError("duplicate tool name in the MCP registry")
if any(
    a.name in {"tenant_id", "actor_id", "approval_token", "trace_id"}
    for s in REGISTRY
    for a in s.args
):
    raise RuntimeError("a tool must not take a caller-supplied identity or approval argument")


def schema_text(spec: ToolSpec) -> str:
    return canonical_json(
        {
            "name": spec.name,
            "kind": spec.kind.value,
            "scope": spec.scope,
            "args": [
                {"name": a.name, "type": a.type.value, "required": a.required}
                | ({"min": a.low, "max": a.high} if a.type is ArgType.INT else {})
                | ({"choices": list(a.choices)} if a.choices else {})
                for a in spec.args
            ],
        }
    )


def registry_digest() -> str:
    return sha256(canonical_json([schema_text(s) for s in REGISTRY]).encode()).hexdigest()
