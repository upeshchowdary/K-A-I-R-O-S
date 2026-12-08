"""Multimodal inputs (MASTER_SPEC §10): the secure image gate comes before any classifier or OCR."""

from farmmargin.intelligence.multimodal.image_gate import (
    POLICY_VERSION,
    GateOutcome,
    GateRejected,
    ImageFacts,
    ImagePolicy,
    QualityCheck,
    QualityMetrics,
    inspect_image,
    sniff_format,
)

__all__ = [
    "POLICY_VERSION",
    "GateOutcome",
    "GateRejected",
    "ImageFacts",
    "ImagePolicy",
    "QualityCheck",
    "QualityMetrics",
    "inspect_image",
    "sniff_format",
]
