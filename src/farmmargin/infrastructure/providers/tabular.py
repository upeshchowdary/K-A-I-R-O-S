"""Strict bounded CSV parsing into raw text cells. Values are not interpreted here."""

import csv
import io

from farmmargin.domain.sources.batch import ParsedTable, RawPayload, SourceFetchError

MAX_ROWS = 1_000_000
MAX_CELL_CHARS = 4096


def parse_csv(payload: RawPayload) -> ParsedTable:
    if payload.outcome != "CONTENT" or payload.media_type != "text/csv":
        raise SourceFetchError("INVALID_SCHEMA", "CSV content required")
    try:
        text = payload.content.decode("utf-8-sig")
        reader = csv.reader(io.StringIO(text, newline=""), strict=True)
        header = next(reader, None)
        if header is None:
            raise SourceFetchError("INVALID_SCHEMA", "CSV header missing")
        rows: list[tuple[str, ...]] = []
        for row in reader:
            if not row:
                continue
            if len(rows) >= MAX_ROWS or any(len(cell) > MAX_CELL_CHARS for cell in row):
                raise SourceFetchError("INVALID_SCHEMA", "CSV exceeds row or cell bound")
            rows.append(tuple(row))
    except (UnicodeDecodeError, csv.Error):
        raise SourceFetchError("INVALID_SCHEMA", "Unparseable CSV") from None
    return ParsedTable(columns=tuple(c.strip() for c in header), rows=tuple(rows))
