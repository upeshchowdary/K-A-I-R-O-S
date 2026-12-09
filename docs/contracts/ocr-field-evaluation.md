# M09 pre-confirmation field evaluation

Run `uv run python -m scripts.evaluate_ocr_fields --gold GOLD.jsonl --drafts DRAFTS.jsonl` locally. Both files must be UTF-8. Keep private receipts, annotations, and draft exports outside version control. The command prints aggregate counts and rates.

Each gold line identifies the SHA-256 of the **stored, re-encoded image** that OCR read. Supply the document type, human-annotated document language (`te`, `hi`, `en`, or `mixed`), and the critical fields selected for evaluation. For example, this synthetic annotation scores one receipt total of ₹300.

```json
{"source_sha256":"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","document_type":"RECEIPT","language":"te","fields":[{"key":"total","value":30000}]}
```

Each prediction line is the unmodified `draft` object from the OCR draft API, before farmer corrections. Export one candidate per image per experiment. Score each model and parser revision separately against the same frozen annotations. Include failed reads in the gold file even when they produced no draft. An empty predictions file is valid. Duplicate or unmatched predictions invalidate the run.

Amounts use integer paise, quantities use exact decimal strings, and units and dates follow the parser's field contract. A null annotation means the reviewer explicitly found an optional critical field absent. An omitted key is outside the scoring scope. The exact-match denominator includes every annotated present field, including those on missing or wrong-type drafts. Explicitly absent annotations contribute to unexpected-read counts. A wrong confident read is a confident parser candidate that disagrees with the annotation. Every critical field still requires human confirmation before material use.

Results include overall counts, language/document-type groups, and field breakdowns within each group. Receipt rows are matched by line number before counts are pooled by field. A null rate indicates a zero denominator. Keep the report with the dataset revision, model and parser versions, and split provenance. For real evaluation, use licensed, approved, redacted documents with independent annotations and supplier/template/time-separated held-out data. Separate evidence is needed for dataset rights, splits, document classification, word error rate, and downstream authorization.
