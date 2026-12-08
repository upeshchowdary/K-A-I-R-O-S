"""M05 review-score evaluation against reviewer-labelled outcomes (MASTER_SPEC §9.1 M05).

- Abstentions (INSUFFICIENT_COHORT, NOT_SCORABLE) are counted on their own. They are never treated
  as WITHIN, and they are left out of precision, recall and review burden.
- Review burden: flags (HIGH or LOW) per 100 scored items, over every scored review whether or not
  it has a label (it is the reviewers' workload).
- Precision@k: the scored, labelled items ranked by |robust z| (ties by item id); the share of the
  top min(k, n) that reviewers confirmed. Recall: confirmed anomalies that were flagged, over the
  confirmed anomalies that were scored. False flags: flagged items reviewers marked NOT_ANOMALY.
- An item without a label is unknown, never a negative. A ratio with an empty base is None.
"""

from decimal import Decimal, localcontext
from typing import Literal

from farmmargin.core.contracts import NonEmpty
from farmmargin.core.numeric import WORK_CONTEXT, StrictModel
from farmmargin.intelligence.ml.anomaly.baseline import ABSTAIN, FLAGGED, AnomalyReview

_RATIO_PLACES = Decimal("1e-6")


class ReviewLabel(StrictModel):
    item_id: NonEmpty
    outcome: Literal["CONFIRMED_ANOMALY", "NOT_ANOMALY"]


class ReviewMetrics(StrictModel):
    k: int
    items: int
    abstained: int
    scored: int
    flagged: int
    labelled_scored: int
    unlabelled_scored: int
    confirmed_scored: int
    confirmed_abstained: int
    true_flags: int
    false_flags: int
    precision_at_k: Decimal | None
    recall: Decimal | None
    flags_per_100: Decimal | None


def _ratio(num: int, den: int, scale: int = 1) -> Decimal | None:
    if den == 0:
        return None
    with localcontext(WORK_CONTEXT):
        return (Decimal(num * scale) / Decimal(den)).quantize(_RATIO_PLACES)


def evaluate_reviews(
    reviews: list[AnomalyReview], labels: list[ReviewLabel], k: int
) -> ReviewMetrics:
    if not isinstance(k, int) or isinstance(k, bool) or k < 1:
        raise ValueError("k must be a positive integer")
    by_id: dict[str, AnomalyReview] = {}
    for r in reviews:
        if r.item_id in by_id:
            raise ValueError(f"Duplicate review for item {r.item_id}")
        by_id[r.item_id] = r
    outcome: dict[str, str] = {}
    for lab in labels:
        if lab.item_id in outcome:
            raise ValueError(f"Duplicate label for item {lab.item_id}")
        if lab.item_id not in by_id:
            raise ValueError(f"Label for an item that was not reviewed: {lab.item_id}")
        outcome[lab.item_id] = lab.outcome
    scored = [r for r in reviews if r.status not in ABSTAIN]
    flagged = [r for r in scored if r.status in FLAGGED]
    labelled = [r for r in scored if r.item_id in outcome]
    positive = {i for i, o in outcome.items() if o == "CONFIRMED_ANOMALY"}
    confirmed_scored = sum(1 for r in labelled if r.item_id in positive)
    confirmed_abstained = sum(1 for r in reviews if r.status in ABSTAIN and r.item_id in positive)
    true_flags = sum(1 for r in flagged if r.item_id in positive)
    false_flags = sum(1 for r in flagged if outcome.get(r.item_id) == "NOT_ANOMALY")

    def magnitude(r: AnomalyReview) -> Decimal:
        if r.robust_z is None:  # a scored review always carries z
            raise ValueError(f"Scored review without robust z: {r.item_id}")
        return abs(r.robust_z)

    ranked = sorted(labelled, key=lambda r: (-magnitude(r), r.item_id))
    top = ranked[: min(k, len(ranked))]
    hits = sum(1 for r in top if r.item_id in positive)
    return ReviewMetrics(
        k=k,
        items=len(reviews),
        abstained=len(reviews) - len(scored),
        scored=len(scored),
        flagged=len(flagged),
        labelled_scored=len(labelled),
        unlabelled_scored=len(scored) - len(labelled),
        confirmed_scored=confirmed_scored,
        confirmed_abstained=confirmed_abstained,
        true_flags=true_flags,
        false_flags=false_flags,
        precision_at_k=_ratio(hits, len(top)),
        recall=_ratio(true_flags, confirmed_scored),
        flags_per_100=_ratio(len(flagged), len(scored), 100),
    )
