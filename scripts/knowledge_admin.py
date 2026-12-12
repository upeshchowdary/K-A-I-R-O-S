"""Load, review and publish reviewed-evidence knowledge versions (P08, migration 029).

    uv run python -m scripts.knowledge_admin load MANIFEST.yaml        # ingest login, PENDING only
    uv run python -m scripts.knowledge_admin show DOC_ID VERSION       # the seal to read and review
    uv run python -m scripts.knowledge_admin review DOC_ID VERSION --decision REVIEWED \\
        --reviewer ID --seen-sha256 HASH                               # owner login
    uv run python -m scripts.knowledge_admin publish DOC_ID VERSION    # owner login

`load` uses FARMMARGIN_INGEST_DATABASE_URL and can never review or publish. `review` and `publish`
use FARMMARGIN_MIGRATION_DATABASE_URL (the schema owner). `review` needs the content hash the
reviewer actually saw (`show` prints it) and refuses any other, so a version cannot be approved
blind or after its text changed. Nothing here prints chunk text, a URL or a secret; output is one
JSON object. Exit 0 done, 2 not configured or bad input, 1 refused or failed.
"""

import argparse
import json
import os
import sys
from collections.abc import Sequence
from pathlib import Path
from typing import Any

import yaml
from pydantic import SecretStr, ValidationError
from sqlalchemy import create_engine
from sqlalchemy.engine import Engine, make_url
from sqlalchemy.exc import SQLAlchemyError

from farmmargin.domain.knowledge.manifest import VersionIn
from farmmargin.infrastructure import knowledge_admin as ka


def _dotenv() -> dict[str, str]:
    path = Path(".env")
    out: dict[str, str] = {}
    if path.is_file():
        for line in path.read_text(encoding="utf-8").splitlines():
            key, sep, value = line.partition("=")
            if sep and not key.lstrip().startswith("#"):
                out[key.strip()] = value.strip().strip("'\"")
    return out


def _secret(name: str, environ: Any) -> SecretStr | None:
    value = environ.get(name) or _dotenv().get(name)
    return SecretStr(value) if value else None


def _engine(url: SecretStr | None) -> Engine | None:
    if url is None:
        return None
    parsed = make_url(url.get_secret_value())
    if parsed.get_backend_name() != "postgresql":
        return None
    return create_engine(
        parsed.set(drivername="postgresql+psycopg"),
        hide_parameters=True,
        connect_args={"connect_timeout": 5},
    )


def _parse(argv: Sequence[str] | None) -> argparse.Namespace:
    p = argparse.ArgumentParser(prog="scripts.knowledge_admin", description=__doc__)
    sub = p.add_subparsers(dest="cmd", required=True)
    sub.add_parser("load").add_argument("manifest", type=Path)
    for name in ("show", "review", "publish"):
        q = sub.add_parser(name)
        q.add_argument("doc_id")
        q.add_argument("version", type=int)
        if name == "review":
            q.add_argument("--decision", choices=("REVIEWED", "REJECTED"), required=True)
            q.add_argument("--reviewer", required=True)
            q.add_argument("--seen-sha256", required=True)
    return p.parse_args(argv)


def _seal_json(s: ka.Seal) -> dict[str, Any]:
    return {
        "doc_id": s.doc_id,
        "version": s.version,
        "chunk_count": s.chunk_count,
        "stored_chunks": s.stored_chunks,
        "content_sha256": s.content_sha256,
        "decision": s.decision,
    }


def main(argv: Sequence[str] | None = None) -> int:
    args = _parse(argv)
    ingest = args.cmd == "load"
    need = "FARMMARGIN_INGEST_DATABASE_URL" if ingest else "FARMMARGIN_MIGRATION_DATABASE_URL"
    engine = _engine(_secret(need, os.environ))
    if engine is None:
        print(json.dumps({"error": f"{need} is not configured (PostgreSQL)"}))
        return 2
    try:
        if ingest:
            try:
                version = VersionIn.model_validate(
                    yaml.safe_load(args.manifest.read_text(encoding="utf-8"))
                )
            except (OSError, yaml.YAMLError, ValidationError):
                print(json.dumps({"error": "INVALID_MANIFEST"}))
                return 2
            with engine.begin() as conn:
                out = ka.load_version(conn, version)
        elif args.cmd == "show":
            with engine.connect() as conn:
                out = ka.describe(conn, args.doc_id, args.version)
        elif args.cmd == "review":
            with engine.begin() as conn:
                out = ka.record_review(
                    conn,
                    args.doc_id,
                    args.version,
                    decision=args.decision,
                    reviewer=args.reviewer,
                    seen_sha256=args.seen_sha256,
                )
        else:
            with engine.begin() as conn:
                ka.publish(conn, args.doc_id, args.version)
                out = ka.describe(conn, args.doc_id, args.version)
    except ka.KnowledgeAdminError as e:
        print(json.dumps({"error": e.code}))
        return 1
    except SQLAlchemyError:
        print(json.dumps({"error": "DB_UNAVAILABLE"}))
        return 1
    finally:
        engine.dispose()
    print(json.dumps(_seal_json(out), sort_keys=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())
