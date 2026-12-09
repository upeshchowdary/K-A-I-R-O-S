import json
import sys
from pathlib import Path
from uuid import uuid4

import pytest
from pydantic import ValidationError
from scripts.evaluate_ocr_fields import GoldDocument, GoldField, evaluate, main
from tests.unit.test_ocr_draft import EMPTY, NOW, _media, _result, receipt

from farmmargin.application.ocr_drafts import OcrDraft, build_draft

pytestmark = pytest.mark.unit


def _gold(sha: str = "a") -> GoldDocument:
    return GoldDocument(
        source_sha256=sha * 64,
        document_type="RECEIPT",
        language="te",
        fields=(
            GoldField(key="total", value=88_301),
            GoldField(key="line.1.quantity", value="2.00"),
            GoldField(key="line.1.unit", value="kg"),
            GoldField(key="invoice_number", value=None),
        ),
    )


def _draft() -> OcrDraft:
    return build_draft(
        draft_id=uuid4(),
        media=_media("a" * 64),
        result=_result("a" * 64, receipt()),
        catalog=EMPTY,
        catalog_sha256="b" * 64,
        now=NOW,
    )


def test_cli_counts_missing_drafts_and_confident_mistakes(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, capsys: pytest.CaptureFixture[str]
) -> None:
    gold = tmp_path / "gold.jsonl"
    predictions = tmp_path / "drafts.jsonl"
    missing = _gold("b").model_copy(update={"language": "hi"})
    gold.write_text(_gold().model_dump_json() + "\n" + missing.model_dump_json(), encoding="utf-8")
    predictions.write_text(_draft().model_dump_json(), encoding="utf-8")
    monkeypatch.setattr(
        sys, "argv", ["evaluate", "--gold", str(gold), "--drafts", str(predictions)]
    )
    main()
    report = json.loads(capsys.readouterr().out)
    total = report["all"]
    assert (total["documents"], total["missing_drafts"], total["present_fields"]) == (2, 1, 6)
    assert total["exact_present_rate"] == 1 / 6  # 2.00 and 2 are the same exact decimal
    assert total["missing_reads"] == 4 and total["unexpected_reads"] == 1
    assert report["te/RECEIPT"]["wrong_confident_reads"] >= 1
    assert report["hi/RECEIPT"]["wrong_among_confident_rate"] is None
    assert total["confident_reads"] + total["review_or_missing"] == 8
    assert report["te/RECEIPT/total"]["wrong_among_confident_rate"] == 1
    assert report["te/RECEIPT/line.quantity"]["exact_present_rate"] == 1
    predictions.write_text('{"raw_text":"private example"}', encoding="utf-8")
    with pytest.raises(SystemExit) as error:
        main()
    assert (
        error.value.code == 2
        and capsys.readouterr().err == "Evaluation failed: Invalid OcrDraft on line 1\n"
    )


def test_scorer_rejects_ambiguous_inputs() -> None:
    draft = _draft()
    for gold, predictions in (
        ([], []),
        ([_gold(), _gold()], []),
        ([_gold("b")], [draft]),
        ([_gold()], [draft, draft]),
    ):
        with pytest.raises(ValueError):
            evaluate(gold, predictions)
    with pytest.raises(ValidationError):
        GoldField(key="total", value="88300")
    with pytest.raises(ValidationError):
        GoldDocument(
            source_sha256="a" * 64,
            document_type="PRODUCT_LABEL",
            language="te",
            fields=_gold().fields,
        )
    with pytest.raises(ValidationError):
        GoldDocument(
            source_sha256="a" * 64,
            document_type="RECEIPT",
            language="en",
            fields=(_gold().fields[0],) * 2,
        )


def test_wrong_document_type_counts_against_gold_fields() -> None:
    gold = GoldDocument(
        source_sha256="a" * 64,
        document_type="PRODUCT_LABEL",
        language="mixed",
        fields=(GoldField(key="registration_no", value="SYN-ONLY"),),
    )
    result = evaluate([gold], [_draft()])["all"]
    assert result["wrong_document_type"] == 1 and result["missing_drafts"] == 0
    assert result["exact_present_rate"] == 0 and result["wrong_among_confident_rate"] is None
