from collections.abc import Collection
from uuid import UUID

from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession


async def permits_processing(
    session: AsyncSession,
    *,
    consent_id: UUID,
    farm_id: UUID,
    purpose: str,
    fields: Collection[str],
    version: int,
) -> bool:
    """Recheck persisted consent inside the authenticated operation's transaction.

    Call before consuming a cached result and again before dispatch. Hold the share
    lock through the local business write. Never cache a successful decision.
    """
    if not fields or version != 1:
        return False
    result = await session.scalar(
        text("""SELECT true FROM fm.consents
        WHERE id=:id AND farm_id=:farm AND purpose=:purpose AND version=:version
          AND revoked_at IS NULL AND expires_at>clock_timestamp()
          AND CAST(:fields AS text[]) <@ fields FOR SHARE"""),
        dict(id=consent_id, farm=farm_id, purpose=purpose, version=version, fields=sorted(fields)),
    )
    return result is True
