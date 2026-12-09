"""Score pre-confirmation OCR fields. See docs/contracts/ocr-field-evaluation.md."""

import argparse
import json
from collections.abc import Iterable, Iterator
from dataclasses import asdict, dataclass
from pathlib import Path
from typing import Literal

from pydantic import Field, model_validator

from farmmargin.application.ocr_drafts import SHA, OcrDraft
from farmmargin.core.numeric import StrictModel, exact_decimal
from farmmargin.domain.procurement.ocr.fields import (
    FIELD_KEY,
    DocumentType,
    DraftField,
    field_spec,
    value_ok,
)


class GoldField(StrictModel):
    key: str = Field(pattern=FIELD_KEY.pattern)
    value: int | str | None

    @model_validator(mode="after")
    def valid_expected_value(self) -> "GoldField":
        kind, critical, optional = field_spec(self.key)
        if not critical or (self.value is None and not optional):
            raise ValueError("Expected a critical field with an allowed value")
        if self.value is not None and not value_ok(kind, self.value):
            raise ValueError("Invalid field value or unit")
        if kind == "QUANTITY" and isinstance(self.value, str) and exact_decimal(self.value) <= 0:
            raise ValueError("Gold quantity must be positive")
        return self


class GoldDocument(StrictModel):
    source_sha256: str = Field(pattern=SHA)
    document_type: DocumentType
    language: Literal["en", "te", "hi", "mixed"]
    fields: tuple[GoldField, ...] = Field(min_length=1)

    @model_validator(mode="after")
    def valid_keys(self) -> "GoldDocument":
        keys = {f.key for f in self.fields}
        if len(keys) != len(self.fields):
            raise ValueError("Duplicate field annotation")
        label_keys = {
            "product_name",
            "net_unit",
            "net_quantity",
            "registration_no",
            "manufactured_on",
            "expires_on",
        }
        if any((k in label_keys) != (self.document_type == "PRODUCT_LABEL") for k in keys):
            raise ValueError("Annotated field does not belong to document type")
        return self


@dataclass
class Counts:
    documents: int = 0
    missing_drafts: int = 0
    wrong_document_type: int = 0
    present_fields: int = 0
    exact_present: int = 0
    absent_fields: int = 0
    unexpected_reads: int = 0
    missing_reads: int = 0
    confident_reads: int = 0
    wrong_confident_reads: int = 0
    review_or_missing: int = 0

    def observe(self, expected: GoldField, field: DraftField | None) -> None:
        value = field.value if field else None
        same = value == expected.value
        if (
            field
            and field.kind == "QUANTITY"
            and isinstance(value, str)
            and isinstance(expected.value, str)
        ):
            same = exact_decimal(value) == exact_decimal(expected.value)
        if expected.value is None:
            self.absent_fields += 1
            self.unexpected_reads += int(value is not None)
        else:
            self.present_fields += 1
            self.exact_present += int(same)
            self.missing_reads += int(value is None)
        if field and field.status == "CONFIDENT" and value is not None:
            self.confident_reads += 1
            self.wrong_confident_reads += int(not same)
        else:
            self.review_or_missing += 1

    def report(self) -> dict[str, int | float | None]:
        return {
            **asdict(self),
            "exact_present_rate": self.exact_present / self.present_fields
            if self.present_fields
            else None,
            "wrong_among_confident_rate": self.wrong_confident_reads / self.confident_reads
            if self.confident_reads
            else None,
        }


def evaluate(
    gold: Iterable[GoldDocument], drafts: Iterable[OcrDraft]
) -> dict[str, dict[str, int | float | None]]:
    annotations: dict[str, GoldDocument] = {}
    for doc in gold:
        if doc.source_sha256 in annotations:
            raise ValueError("Duplicate annotated image")
        annotations[doc.source_sha256] = doc
    if not annotations:
        raise ValueError("No annotated documents")
    groups: dict[str, Counts] = {"all": Counts()}

    def score(doc: GoldDocument, draft: OcrDraft | None) -> None:
        correct_type = draft is not None and draft.document_type == doc.document_type
        fields = {f.key: f for f in draft.document.fields} if draft and correct_type else {}
        subgroup = f"{doc.language}/{doc.document_type}"
        buckets: dict[str, list[GoldField]] = {"all": list(doc.fields), subgroup: list(doc.fields)}
        for annotation in doc.fields:
            # Compare like fields across receipt rows without losing their line alignment.
            key = annotation.key
            if key.startswith("line."):
                key = "line." + key.rsplit(".", 1)[-1]
            buckets.setdefault(f"{subgroup}/{key}", []).append(annotation)
        for group, annotations_in_group in buckets.items():
            counts = groups.setdefault(group, Counts())
            counts.documents += 1
            counts.missing_drafts += int(draft is None)
            counts.wrong_document_type += int(draft is not None and not correct_type)
            for annotation in annotations_in_group:
                counts.observe(annotation, fields.get(annotation.key))

    for draft in drafts:
        annotation = annotations.pop(draft.provenance.source_sha256, None)
        if annotation is None:
            raise ValueError("Unmatched or duplicate draft image")
        score(annotation, draft)
    for doc in annotations.values():
        score(doc, None)
    return {key: counts.report() for key, counts in sorted(groups.items())}


def rows[T: (GoldDocument, OcrDraft)](path: Path, model: type[T]) -> Iterator[T]:
    with path.open(encoding="utf-8") as stream:
        for number, line in enumerate(stream, 1):
            if line.strip():
                try:
                    yield model.model_validate_json(line)
                except ValueError:
                    raise ValueError(f"Invalid {model.__name__} on line {number}") from None


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--gold", type=Path, required=True)
    parser.add_argument("--drafts", type=Path, required=True)
    args = parser.parse_args()
    try:
        report = evaluate(rows(args.gold, GoldDocument), rows(args.drafts, OcrDraft))
    except (OSError, UnicodeError):
        parser.exit(2, "Could not read evaluation inputs.\n")
    except ValueError as exc:
        parser.exit(2, f"Evaluation failed: {exc}\n")
    print(json.dumps(report, indent=2, allow_nan=False))


if __name__ == "__main__":
    main()
