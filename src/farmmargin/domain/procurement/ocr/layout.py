"""Tokens to reading-order lines, keyword segments and field candidates (deterministic).

Lines are built from geometry only: tokens are sorted by page, vertical centre, left edge and then
content, so the input order of tokens never changes the result. A token joins a line when its
vertical centre lies within half the taller height of the line's first token.
"""

import re
from dataclasses import dataclass, field
from decimal import Decimal
from typing import Protocol, get_args

from farmmargin.domain.procurement.ocr.fields import (
    CONFLICT_REASONS,
    DraftField,
    Reason,
    TokenRef,
    field_spec,
)
from farmmargin.domain.procurement.ocr.lexicon import Reading, normalize_text
from farmmargin.domain.procurement.ocr.policy import CONFIDENCE_THRESHOLD


class TokenLike(Protocol):
    @property
    def page(self) -> int: ...
    @property
    def text(self) -> str: ...
    @property
    def polygon(self) -> tuple[tuple[int, int], ...]: ...
    @property
    def confidence(self) -> Decimal | None: ...


@dataclass(frozen=True)
class Piece:
    """A whitespace-separated part of one token's text."""

    raw: str
    text: str  # normalized
    token: int  # index in the OCR result


@dataclass(frozen=True)
class Line:
    page: int
    top: int
    height: int
    pieces: tuple[Piece, ...]

    @property
    def text(self) -> str:
        return " ".join(p.text for p in self.pieces)


def _box(t: TokenLike) -> tuple[int, int, int, int]:
    xs, ys = [p[0] for p in t.polygon], [p[1] for p in t.polygon]
    return min(xs), min(ys), max(xs), max(ys)


def lines_of(tokens: tuple[TokenLike, ...]) -> list[Line]:
    def key(i: int) -> tuple[object, ...]:
        t = tokens[i]
        x0, y0, x1, y1 = _box(t)
        conf = "" if t.confidence is None else str(t.confidence)
        return (t.page, y0 + y1, x0, x1, t.text, t.polygon, conf)

    order = sorted(range(len(tokens)), key=key)
    groups: list[list[int]] = []
    for i in order:
        _, y0, _, y1 = _box(tokens[i])
        if groups:
            first = tokens[groups[-1][0]]
            _, f0, _, f1 = _box(first)
            if first.page == tokens[i].page and abs((y0 + y1) - (f0 + f1)) <= max(y1 - y0, f1 - f0):
                groups[-1].append(i)
                continue
        groups.append([i])
    out: list[Line] = []
    for g in groups:
        g.sort(key=lambda i: (_box(tokens[i])[0], key(i)))
        pieces = tuple(
            Piece(raw=raw, text=normalize_text(raw), token=i)
            for i in g
            for raw in tokens[i].text.split()
            if normalize_text(raw)
        )
        if pieces:
            boxes = [_box(tokens[i]) for i in g]
            out.append(
                Line(
                    page=tokens[g[0]].page,
                    top=min(b[1] for b in boxes),
                    height=max(b[3] - b[1] for b in boxes),
                    pieces=pieces,
                )
            )
    return out


def segments(
    line: Line, patterns: tuple[tuple[str, re.Pattern[str]], ...]
) -> tuple[tuple[Piece, ...], list[tuple[str, tuple[Piece, ...]]]]:
    """Split a line at keyword matches: (pieces before the first keyword, [(kind, value pieces)]).

    A piece that straddles a keyword's end ("No:123") is split so its tail is a value piece.
    """
    spans: list[tuple[int, int, Piece]] = []
    pos = 0
    folds = [p.text.casefold() for p in line.pieces]
    for p, f in zip(line.pieces, folds, strict=True):
        spans.append((pos, pos + len(f), p))
        pos += len(f) + 1
    folded = " ".join(folds)
    found: list[tuple[int, int, str]] = []
    for kind, pattern in patterns:
        found.extend((m.start(), m.end(), kind) for m in pattern.finditer(folded) if m.end() > 0)
    found.sort(key=lambda m: (m[0], -m[1]))
    matches: list[tuple[int, int, str]] = []
    for m in found:
        if not matches or m[0] >= matches[-1][1]:
            matches.append(m)
    if not matches:
        return line.pieces, []
    split: list[tuple[int, int, Piece]] = []
    for start, end, p in spans:
        cut = next((m[1] for m in matches if start < m[1] < end), None)
        if cut is None or end - start != len(p.text):
            split.append((start, end, p))
            continue
        head, tail = p.text[: cut - start], p.text[cut - start :]
        split.append((start, cut, Piece(raw=head, text=head, token=p.token)))
        split.append((cut, end, Piece(raw=tail, text=tail, token=p.token)))
    lead = tuple(p for s, _, p in split if s < matches[0][0])
    out: list[tuple[str, tuple[Piece, ...]]] = []
    for n, (_, end, kind) in enumerate(matches):
        stop = matches[n + 1][0] if n + 1 < len(matches) else len(folded) + 1
        values = tuple(
            Piece(raw=p.raw, text=cleaned, token=p.token)
            for s, _, p in split
            if end <= s < stop
            and (cleaned := p.text.lstrip(":#=").strip())
            and re.search(r"\w", cleaned)
        )
        out.append((kind, values))
    return lead, out


_ORDER = {r: n for n, r in enumerate(get_args(Reason))}


@dataclass
class Candidate:
    """A field being read: reading, the pieces it came from, and reasons added by checks."""

    key: str
    value: int | str | None = None
    alternatives: tuple[int | str, ...] = ()
    reasons: list[str] = field(default_factory=list)
    pieces: tuple[Piece, ...] = ()
    catalog_value: str | None = None

    @classmethod
    def read(cls, key: str, reading: Reading, pieces: tuple[Piece, ...]) -> "Candidate":
        return cls(key, reading.value, reading.alternatives, list(reading.reasons), pieces)

    def add(self, *reasons: str) -> None:
        self.reasons.extend(reasons)

    def build(self, tokens: tuple[TokenLike, ...]) -> DraftField:
        kind, critical, absent = field_spec(self.key)
        if not self.pieces:
            return DraftField(
                key=self.key,
                kind=kind,
                critical=critical,
                absent_allowed=absent,
                status="MISSING",
                catalog_value=self.catalog_value,
            )
        used = sorted({p.token for p in self.pieces})
        refs = tuple(
            TokenRef(
                index=i,
                page=tokens[i].page,
                polygon=tokens[i].polygon,
                confidence=tokens[i].confidence,
            )
            for i in used
        )
        confs = [r.confidence for r in refs]
        weakest = None if any(c is None for c in confs) else min(c for c in confs if c is not None)
        reasons = set(self.reasons)
        if weakest is None:
            reasons.add("OCR_CONFIDENCE_UNKNOWN")
        elif weakest < CONFIDENCE_THRESHOLD:
            reasons.add("OCR_CONFIDENCE_LOW")
        if self.value is None and not reasons:
            reasons.add("UNREADABLE_NUMBER")
        ordered = tuple(sorted(reasons, key=_ORDER.__getitem__))
        status = (
            "CONFLICT" if reasons & CONFLICT_REASONS else "UNCERTAIN" if reasons else "CONFIDENT"
        )
        return DraftField.model_validate(
            dict(
                key=self.key,
                kind=kind,
                critical=critical,
                absent_allowed=absent,
                status=status,
                reasons=ordered,
                value=self.value,
                alternatives=self.alternatives,
                confidence=weakest,
                catalog_value=self.catalog_value,
                raw_text=" ".join(p.raw for p in self.pieces)[:2048],
                tokens=refs,
            )
        )
