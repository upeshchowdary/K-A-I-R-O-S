"""Build the Colab .ipynb files from their reviewed percent-format sources (`# %%` cells).

Run: python training/colab/build_notebooks.py. The .py files are canonical; the .ipynb files are
generated so they can be uploaded to Colab (File -> Upload notebook) without extra tools.
"""

import json
from pathlib import Path

HERE = Path(__file__).parent
SOURCES = ("m04_paddy_triage.py", "m01_price_forecast.py", "eye_router_ocr_eval.py", "hf_candidates_eval.py")


def cells(text: str) -> list[dict]:
    out = []
    for chunk in text.split("# %%")[1:]:
        header, _, body = chunk.partition("\n")
        if header.strip() == "[markdown]":
            lines = [ln[2:] if ln.startswith("# ") else ln.lstrip("#") for ln in body.strip("\n").splitlines()]
            out.append({"cell_type": "markdown", "metadata": {}, "source": "\n".join(lines)})
        else:
            out.append({"cell_type": "code", "metadata": {}, "execution_count": None, "outputs": [],
                        "source": body.strip("\n")})
    return out


for name in SOURCES:
    nb = {
        "nbformat": 4, "nbformat_minor": 5,
        "metadata": {"kernelspec": {"name": "python3", "display_name": "Python 3"},
                     "accelerator": "GPU", "colab": {"provenance": []}},
        "cells": cells((HERE / name).read_text(encoding="utf-8")),
    }
    target = HERE / name.replace(".py", ".ipynb")
    target.write_text(json.dumps(nb, indent=1, ensure_ascii=False) + "\n", encoding="utf-8", newline="\n")
    print("wrote", target.name, len(nb["cells"]), "cells")
