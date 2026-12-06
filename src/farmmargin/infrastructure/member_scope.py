from sqlalchemy import text
from sqlalchemy.ext.asyncio import AsyncSession

from farmmargin.core.identity import Claims


async def bind_member(db: AsyncSession, claims: Claims) -> str | None:
    await db.execute(
        text("""SELECT set_config('fm.issuer',:issuer,true),set_config('fm.subject',:subject,true),
        set_config('fm.member_id',:membership,true)"""),
        dict(issuer=claims.issuer, subject=claims.subject, membership=str(claims.membership)),
    )
    role = await db.scalar(
        text("""SELECT m.role FROM fm.memberships m JOIN fm.users u ON m.user_id=u.id
        WHERE m.id=:member AND m.tenant_id=:tenant AND u.issuer=:issuer AND u.subject=:subject"""),
        dict(
            member=claims.membership,
            tenant=claims.tenant,
            issuer=claims.issuer,
            subject=claims.subject,
        ),
    )
    return str(role) if role is not None else None
