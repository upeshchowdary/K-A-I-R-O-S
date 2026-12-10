"""Pinned extra intermediates for providers that send an incomplete TLS chain."""

import ssl
from pathlib import Path

import pytest

from farmmargin.domain.sources.batch import SourceFetchError
from farmmargin.infrastructure.providers import http

pytestmark = pytest.mark.unit


def test_pinned_cross_sign_loads_on_top_of_certifi_roots() -> None:
    ctx = http.tls_context_with(("letsencrypt-root-yr-by-x1.pem",))
    assert ctx.verify_mode is ssl.CERT_REQUIRED and ctx.check_hostname
    assert not ctx.verify_flags & ssl.VERIFY_X509_PARTIAL_CHAIN  # the cross-sign is never an anchor
    subjects: set[str] = set()
    for cert in ctx.get_ca_certs():
        subjects.update(str(pair[1]) for rdn in cert["subject"] for pair in rdn
                        if pair[0] == "commonName")  # fmt: skip
    assert {"Root YR", "ISRG Root X1"} <= subjects


def test_fingerprint_mismatch_refuses_to_build_a_context(
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    monkeypatch.setitem(http.PINNED_INTERMEDIATES, "letsencrypt-root-yr-by-x1.pem", "0" * 64)
    with pytest.raises(SourceFetchError):
        http.tls_context_with(("letsencrypt-root-yr-by-x1.pem",))


def test_unknown_name_is_never_loaded(monkeypatch: pytest.MonkeyPatch, tmp_path: Path) -> None:
    (tmp_path / "other.pem").write_text("x", encoding="ascii")
    monkeypatch.setattr(http, "_TRUST_DIR", tmp_path)
    with pytest.raises(SourceFetchError):
        http.tls_context_with(("other.pem",))
