"""Exact, closed JSON codec for the turn journal's values (no pickle, no floats, no guessing).

The orchestrator journals three kinds of value: a model `Outcome`, a tool `Envelope` and its own
`_Final`. This codec turns exactly those, and the typed dataclasses and enums inside them, into
canonical JSON bytes and back. It is driven by the dataclasses' own type hints, so a field added
later is carried or refused, never silently dropped.

- Round trip is exact: `decode(encode(v)) == v`. `Decimal` and aware `datetime` are tagged
  (`$d`, `$t`), a tuple is tagged (`$u`) and a frozenset (`$f`) so none turns into a list; a
  dataclass carries its class name (`$c`) and is rebuilt only as the class its field hint names.
- A float is refused on the way in (a JSON number read back as a binary float is never exact money
  or dose), and a bool is never taken for an int. A mapping key must be a string that does not
  start with `$`.
- On the way out every value is checked against its hint: an unknown field, a missing field with
  no default, a wrong type, a naive datetime, an unknown enum value or an unregistered top-level
  type raises `JournalCodecError` with a short code, never the value.
- Decoding never imports, evaluates or instantiates anything but the registered dataclasses.
"""

from __future__ import annotations

import json
import types
import typing
from collections.abc import Mapping
from dataclasses import MISSING, fields, is_dataclass
from datetime import datetime
from decimal import Decimal, InvalidOperation
from enum import Enum
from typing import Any, get_args, get_origin

MAX_BYTES = 256 * 1024
_Hints = dict[str, Any]


class JournalCodecError(ValueError):
    """A short code only, never the value."""


def _bad(code: str) -> JournalCodecError:
    return JournalCodecError(code)


def _registry() -> dict[str, type]:
    from farmmargin.intelligence.graph import orchestrator as o
    from farmmargin.intelligence.mcp.facade import Envelope
    from farmmargin.intelligence.providers.gateway import Outcome

    return {"Outcome": Outcome, "Envelope": Envelope, "_Final": o._Final}


def encode_value(value: object) -> object:
    if isinstance(value, Enum):
        if not isinstance(value.value, str | int):
            raise _bad("BAD_ENUM")
        return {"$e": type(value).__name__, "v": value.value}
    if value is None or isinstance(value, bool | str):
        return value
    if isinstance(value, int):
        return value
    if isinstance(value, float):
        raise _bad("FLOAT_REFUSED")
    if isinstance(value, Decimal):
        if not value.is_finite():
            raise _bad("NON_FINITE")
        return {"$d": str(value)}
    if isinstance(value, datetime):
        if value.tzinfo is None or value.utcoffset() is None:
            raise _bad("NAIVE_TIME")
        return {"$t": value.isoformat()}
    if isinstance(value, tuple):
        return {"$u": [encode_value(v) for v in value]}
    if isinstance(value, frozenset):
        return {"$f": sorted((encode_value(v) for v in value), key=lambda x: json.dumps(x))}
    if is_dataclass(value) and not isinstance(value, type):
        out: dict[str, object] = {"$c": type(value).__name__}
        for f in fields(value):
            out[f.name] = encode_value(getattr(value, f.name))
        return out
    if isinstance(value, Mapping):
        mapped: dict[str, object] = {}
        for k, v in value.items():
            if not isinstance(k, str) or k.startswith("$"):
                raise _bad("BAD_KEY")
            mapped[k] = encode_value(v)
        return mapped
    if isinstance(value, list):
        return [encode_value(v) for v in value]
    raise _bad("UNSUPPORTED_TYPE")


def encode(value: object) -> bytes:
    """Canonical bytes of a registered top-level value."""
    name = type(value).__name__
    if _registry().get(name) is not type(value):
        raise _bad("UNREGISTERED_TYPE")
    data = json.dumps(
        {"type": name, "v": encode_value(value)},
        sort_keys=True,
        separators=(",", ":"),
        ensure_ascii=False,
        allow_nan=False,
    ).encode("utf-8")
    if len(data) > MAX_BYTES:
        raise _bad("TOO_LARGE")
    return data


def decode(data: bytes) -> object:
    if len(data) > MAX_BYTES:
        raise _bad("TOO_LARGE")
    try:
        doc = json.loads(data.decode("utf-8"), parse_float=_refuse, parse_constant=_refuse)
    except (UnicodeDecodeError, ValueError, _FloatSeen):
        raise _bad("CORRUPT") from None
    if not isinstance(doc, dict) or set(doc) != {"type", "v"} or not isinstance(doc["type"], str):
        raise _bad("CORRUPT")
    cls = _registry().get(doc["type"])
    if cls is None:
        raise _bad("UNREGISTERED_TYPE")
    return _build(cls, doc["v"])


class _FloatSeen(ValueError):
    pass


def _refuse(_: str) -> object:
    raise _FloatSeen


def _build(hint: Any, data: object) -> Any:
    origin = get_origin(hint)
    if hint is Any or hint is object:
        return _free(data)
    if origin in (typing.Union, types.UnionType):
        return _union(get_args(hint), data)
    if hint is type(None):
        if data is not None:
            raise _bad("TYPE_MISMATCH")
        return None
    if origin is tuple:
        return _tuple(hint, data)
    if origin is frozenset:
        (item,) = get_args(hint)
        return frozenset(_build(item, x) for x in _tagged(data, "$f", list))
    if origin in (Mapping, dict) or (origin is not None and issubclass(origin, Mapping)):
        return _mapping(hint, data)
    if isinstance(hint, type):
        return _simple(hint, data)
    raise _bad("UNSUPPORTED_HINT")


def _tagged(data: object, tag: str, kind: type) -> Any:
    if not isinstance(data, dict) or set(data) != {tag} or not isinstance(data[tag], kind):
        raise _bad("TYPE_MISMATCH")
    return data[tag]


def _union(options: tuple[Any, ...], data: object) -> Any:
    for opt in options:
        try:
            return _build(opt, data)
        except JournalCodecError:
            continue
    raise _bad("TYPE_MISMATCH")


def _tuple(hint: Any, data: object) -> tuple[Any, ...]:
    items = _tagged(data, "$u", list)
    args = get_args(hint)
    if len(args) == 2 and args[1] is Ellipsis:
        return tuple(_build(args[0], x) for x in items)
    if len(args) != len(items):
        raise _bad("TYPE_MISMATCH")
    return tuple(_build(a, x) for a, x in zip(args, items, strict=True))


def _mapping(hint: Any, data: object) -> dict[str, Any]:
    if not isinstance(data, dict) or "$c" in data or any(k.startswith("$") for k in data):
        raise _bad("TYPE_MISMATCH")
    args = get_args(hint)
    value_hint = args[1] if len(args) == 2 else Any
    return {k: _build(value_hint, v) for k, v in data.items()}


def _simple(hint: type, data: object) -> Any:
    if hint is bool:
        if not isinstance(data, bool):
            raise _bad("TYPE_MISMATCH")
        return data
    if hint is int:
        if not isinstance(data, int) or isinstance(data, bool):
            raise _bad("TYPE_MISMATCH")
        return data
    if hint is str:
        if not isinstance(data, str):
            raise _bad("TYPE_MISMATCH")
        return data
    if hint is Decimal:
        text = _tagged(data, "$d", str)
        try:
            out = Decimal(text)
        except InvalidOperation:
            raise _bad("TYPE_MISMATCH") from None
        if not out.is_finite():
            raise _bad("TYPE_MISMATCH")
        return out
    if hint is datetime:
        return _datetime(_tagged(data, "$t", str))
    if issubclass(hint, Enum):
        if not isinstance(data, dict) or set(data) != {"$e", "v"} or data["$e"] != hint.__name__:
            raise _bad("TYPE_MISMATCH")
        try:
            return hint(data["v"])
        except ValueError:
            raise _bad("UNKNOWN_ENUM") from None
    if is_dataclass(hint):
        return _dataclass(hint, data)
    raise _bad("UNSUPPORTED_HINT")


def _datetime(text: str) -> datetime:
    try:
        out = datetime.fromisoformat(text)
    except ValueError:
        raise _bad("TYPE_MISMATCH") from None
    if out.tzinfo is None or out.utcoffset() is None:
        raise _bad("NAIVE_TIME")
    return out


def _dataclass(cls: type, data: object) -> Any:
    if not isinstance(data, dict) or data.get("$c") != cls.__name__:
        raise _bad("TYPE_MISMATCH")
    hints = typing.get_type_hints(cls)
    names = {f.name for f in fields(cls) if f.init}
    body = {k: v for k, v in data.items() if k != "$c"}
    if set(body) - names:
        raise _bad("UNKNOWN_FIELD")
    kwargs: _Hints = {}
    for f in fields(cls):
        if not f.init:
            continue
        if f.name in body:
            kwargs[f.name] = _build(hints[f.name], body[f.name])
        elif f.default is MISSING and f.default_factory is MISSING:
            raise _bad("MISSING_FIELD")
    try:
        return cls(**kwargs)
    except (ValueError, TypeError):
        raise _bad("INVALID_VALUE") from None


def _free(data: object) -> Any:
    """An untyped slot (a tool result's `data`): plain JSON plus the tagged exact types."""
    if data is None or isinstance(data, bool | int | str):
        return data
    if isinstance(data, list):
        return [_free(x) for x in data]
    if isinstance(data, dict):
        if set(data) == {"$d"} and isinstance(data["$d"], str):
            return _simple(Decimal, data)
        if set(data) == {"$t"} and isinstance(data["$t"], str):
            return _simple(datetime, data)
        if set(data) == {"$u"} and isinstance(data["$u"], list):
            return tuple(_free(x) for x in data["$u"])
        if set(data) == {"$f"} and isinstance(data["$f"], list):
            return frozenset(_free(x) for x in data["$f"])
        if any(k.startswith("$") for k in data):
            raise _bad("TYPE_MISMATCH")
        return {k: _free(v) for k, v in data.items()}
    raise _bad("TYPE_MISMATCH")
