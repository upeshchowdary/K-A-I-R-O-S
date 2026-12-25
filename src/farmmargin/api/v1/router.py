"""Top-level /api/v1 router."""

from fastapi import APIRouter

from farmmargin.api.v1.market_report import router as market_report_router
from farmmargin.api.v1.preferences import router as preferences_router
from farmmargin.api.v1.sale_options import router as sale_options_router
from farmmargin.api.v1.scenario_runs import router as scenario_runs_router
from farmmargin.api.v1.sources import router as sources_router
from farmmargin.api.v1.system import router as system_router

api_v1_router = APIRouter(prefix="/api/v1")
api_v1_router.include_router(system_router)
api_v1_router.include_router(sources_router)
api_v1_router.include_router(market_report_router)
api_v1_router.include_router(sale_options_router)
api_v1_router.include_router(scenario_runs_router)
api_v1_router.include_router(preferences_router)
