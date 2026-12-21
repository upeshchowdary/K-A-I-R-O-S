# Colab training runners

These are thin, reproducible runners (MASTER_SPEC §9.5): public data only, no secrets in the notebooks, checkpoints in your own Google Drive, and nothing promoted automatically. Edit the `.py` sources and rebuild the notebooks with `python training/colab/build_notebooks.py`.

## Which models need training

| Model | Needs training now? | Why |
|---|---|---|
| **M04** paddy leaf photo triage | **Yes, GPU**: `m04_paddy_triage.ipynb` | Field photos with a verified licence exist (Paddy Doctor, CC BY 4.0). |
| **M01** mandi price forecast | **Yes, CPU (GPU optional)**: `m01_price_forecast.ipynb` | AGMARKNET history since 2006 (GODL). It has to beat the repo's naive baselines. |
| M02 yield, M03 arrivals | Not on Colab | The DES district data is small and ends in 2014-15. It trains in seconds locally once current data exists. |
| M05 anomaly | No | The cohort baseline is built. Isolation Forest needs reviewed anomaly labels, and there are none yet. |
| M06 loss, M07 effects, M08 weather risk | No | The spec says rules come first and ML waits for local outcome labels. |
| M09 OCR | No | PaddleOCR is pretrained. Fine-tuning waits for a redacted receipt gold set (F03-T05). |
| M10 voice / translation | No | Telugu and Hindi work is deferred by the owner. |
| M11 LLM | No | LoRA only after a measured failure that retrieval and prompts cannot fix. |

## M04: steps

1. Get a free IEEE DataPort account and download **Paddy Doctor** (DOI 10.21227/hz4v-af08). Take the original or small version, not an "augmented" one.
2. Upload the zip to Drive at `MyDrive/kairos/paddy_doctor/paddy_doctor.zip`.
3. Optional but recommended: put at least 100 of your own photos that are **not** paddy leaves in `MyDrive/kairos/ood/`. Use other crops, weeds, soil, hands, bags and walls.
4. Open the notebook in Colab, choose a GPU runtime (T4 is enough), and Run all. Expect about 1 to 2 hours. If Colab disconnects, Run all again: training resumes from Drive.
5. If it stops with "Unmapped folders", paste that line back to Claude. Class names are never guessed.
6. Bring back `MyDrive/kairos/runs/m04-paddy-2026-12/m04_bundle.zip`.

## M01: steps

1. Open the notebook in Colab, then open Secrets (key icon). Add `OGD_API_KEY` with your data.gov.in key and turn on notebook access.
2. Run all. The download is rate-limited to 10 requests a minute and cached in Drive, so the first run takes 20 to 40 minutes.
3. Bring back `MyDrive/kairos/runs/m01-ap-2026-12/m01_bundle.zip`.

## What happens with the results

- **M04:** the ONNX model is served in the backend behind the existing image gate. The backend checks preprocessing parity against `m04_parity_cases.npz` and registers the model as a candidate, not a champion. `ACCEPTED_TRIAGE` stays off until an Andhra Pradesh field test with agronomist labels passes, because the training photos come from Tamil Nadu. Until then, answers are `UNCERTAIN` with candidates, `UNSUPPORTED` or `BAD_IMAGE`.
- **M01:** a horizon is served from LightGBM only if its verdict is `CANDIDATE_PASSES_GATES`. That requires winning on paired errors with a 95% CI below zero, P10–P90 coverage between 0.70 and 0.90, and no crop more than 5% worse. Otherwise the baseline stays. Registry promotion still needs a reviewer.

## Licences

- Paddy Doctor: IEEE DataPort licence field "Creative Commons Attribution", linked to CC BY 4.0. Attribution goes in the model card. The Kaggle competition copy is a fallback with **unverified** terms.
- AGMARKNET via data.gov.in: GODL-India, already accepted in `data/reference/licences.yaml`.
- `amazon/chronos-2`: Apache-2.0 per its Hugging Face model card.
- timm pretrained weights: the notebook reads the licence from the Hugging Face card and records it in the bundle.
