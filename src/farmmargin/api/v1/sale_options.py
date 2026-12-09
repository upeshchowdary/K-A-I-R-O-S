"""F04 net sale options (`POST /api/v1/farms/{farm_id}/sale-options`): sell now vs wait.

Only the farm owner (role `farmer`) may ask, under a `margin_analysis` consent that covers `sales`
(a sale option is a prospective sale, as a quote is a prospective expense). Read-only: nothing is
stored and no sale is made; every option needs the farmer's own confirmation. Prices and forecasts
come from the server's point-in-time source data at the server clock, never from the client
(`application/sale_options.py`).
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends

from farmmargin.api.deps import get_clock
from farmmargin.api.v1.identity import Authorized, denied
from farmmargin.application.farm_ledger import MARGIN
from farmmargin.application.market_evidence import EvidenceUnavailable
from farmmargin.application.sale_options import SaleOptionsAnswer, SaleOptionsIn, sale_options
from farmmargin.core.clock import Clock
from farmmargin.core.errors import AppError
from farmmargin.infrastructure import farm_store
from farmmargin.infrastructure.consent import permits_processing

router = APIRouter(tags=["sale-options"])
FIELDS = frozenset({"sales"})


class SaleOptionsOut(SaleOptionsAnswer):
    farm_id: UUID


@router.post("/farms/{farm_id}/sale-options")
async def compare_sale_options(
    farm_id: UUID,
    body: SaleOptionsIn,
    ctx: Authorized,
    clock: Annotated[Clock, Depends(get_clock)],
) -> SaleOptionsOut:
    if ctx.member.role != "farmer":
        raise denied()
    if await farm_store.owned_farm_name(ctx.db, farm_id, lock=False) is None:
        raise AppError(code="NOT_FOUND", message="Record unavailable", status_code=404)
    permitted = False
    for purpose in sorted(MARGIN):
        permitted = permitted or await permits_processing(
            ctx.db,
            consent_id=body.consent_id,
            farm_id=farm_id,
            purpose=purpose,
            fields=FIELDS,
            version=1,
        )
    if not permitted:
        raise AppError(
            code="CONSENT_REQUIRED",
            message="Active consent for this data required",
            status_code=403,
        )
    try:
        answer = await sale_options(ctx.db, body, clock.now_utc())
    except EvidenceUnavailable as exc:
        raise AppError(code=exc.code, message=str(exc), status_code=exc.status) from None
    return SaleOptionsOut(farm_id=farm_id, **dict(answer))
