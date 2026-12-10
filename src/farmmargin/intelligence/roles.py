"""Neutral home of `ActorRole`, shared by the preference core and the approval verifier.

Neither of those modules should import the other just to name a role, so the enum lives here.
`farmmargin.intelligence.graph.preferences` re-exports it, so existing imports keep working.
"""

from __future__ import annotations

from enum import StrEnum

__all__ = ["ActorRole"]


class ActorRole(StrEnum):
    FARMER = "FARMER"  # the farm owner or a member the farm has given rights
    REVIEWER = "REVIEWER"  # staff reviewer
    SYSTEM = "SYSTEM"  # server job, observation, consent cascade
    MEMBER = "MEMBER"  # someone else using the device or farm (family, worker): no rights
    MODEL = "MODEL"  # an LLM: may never write a preference event or approve an action
