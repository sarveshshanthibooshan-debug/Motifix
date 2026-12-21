# Motifix

**Predicting whether a 100 bp DNA window is pathogenic, and checking whether the model can be explained and "rescued" with silent edits.**
A 1D CNN + BiLSTM trained on the ExomeBench `pathogenic_variant` task, served through a dashboard that runs the real model.

> Research prototype for a student project. Not a clinical or diagnostic tool.
> Team, course and project-record details: `[Fill in from project records]`

## Problem and hypothesis

Given a 100 bp window of exome DNA centred on a variant, a classifier must say whether the variant is pathogenic or benign. The project asks three things:

1. Can a small sequence model learn a useful pathogenicity signal from the window alone?
2. Can gradient saliency show where the model is looking, and does it point at the variant site?
3. Can synonymous (silent) edits, chosen with saliency, lower the model's risk score while leaving the amino-acid sequence unchanged ("in-silico rescue")?

The honest answers from this code are in the Benchmark and Project tabs of the app. In short: the model beats a majority-class baseline but only matches a simple k-mer gradient-boosting model in accuracy; saliency does peak near the centre; and silent edits do lower the score, which shows model sensitivity, not biological rescue.

## How it works

```mermaid
flowchart LR
    A[100 bp window<br/>A/C/G/T] --> B[Encode: one-hot ACGT<br/>+ centre Gaussian channel]
    B --> C[Conv1d x2<br/>BatchNorm, GELU]
    C --> D[BiLSTM<br/>hidden 96]
    D --> E[Attention pooling]
    E --> F[MLP head]
    F --> G[Risk score P pathogenic]
    G -->|score >= 0.395| H[Pathogenic call]
    G -->|score < 0.395| I[Benign call]
    G --> J[Saliency, ISM,<br/>silent-edit rescue search]
    J --> K[FastAPI backend] --> L[Browser dashboard]
```

Training lives in `MotifX_2.ipynb`. The app loads the epoch-19 checkpoint (`motifix-app/data/model.pt`) and recomputes every live number with PyTorch.

## Quick start

Needs Python 3.10 or newer. From the repository root:

```bash
cd motifix-app
python -m venv .venv
source .venv/bin/activate            # Windows PowerShell: .\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
python -m uvicorn backend.app:app --port 8000
```

Open http://localhost:8000. If PowerShell blocks activation, skip it and call the venv directly:

```powershell
cd motifix-app
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn backend.app:app --port 8000
```

The first install downloads PyTorch (a few minutes). No API keys or environment variables are needed, so there is no `.env` file.

## Verify it in two minutes

1. **Automated check** (14 tests, about 5 seconds):
   ```bash
   pip install -r requirements-dev.txt
   python -m pytest -q
   ```
   It loads the real model, checks that the four stored sample sequences reproduce their stored probabilities, checks that rescue edits never change the protein, and checks the error handling.
2. **By hand in the app:** on the Overview tab click *Pathogenic, high confidence*. Expect a risk score of about 0.99 and a Pathogenic call. Click *Benign, high confidence* for about 0.005 and a Benign call.
3. **Batch:** open the Batch tab and upload `motifix-app/samples/sample_batch.csv`. It has 5 valid rows and 2 deliberately invalid rows (too short, contains N), which should be flagged rather than crash the page.

## Results

All numbers are computed from the code and data in this repository (test set of 12,000 rows, threshold 0.395 chosen on validation MCC).

| Metric | Value |
|---|---|
| ROC AUC (test) | 0.782 |
| Accuracy (test) | 70.8% |
| MCC / F1 (test) | 0.416 / 0.716 |
| Validation AUC at the shipped checkpoint (epoch 19) | 0.7745 |
| Parameters | 213,474 |
| Gradient boosting on k-mer counts (baseline) | about 70.4% accuracy |

Input ablations on the test set (computed, not retrained): zeroing the centre-position channel drops AUC from 0.782 to 0.613, and shuffling the bases gives 0.516. The ROC, PR, calibration, threshold sweep and rescue-engine evaluation are in the app's Benchmark tab, with each item labelled live or precomputed.

## Limitations

- **Accuracy is modest.** A simple k-mer model reaches about the same accuracy, so treat scores as a ranking signal.
- **The model leans on the centre-position channel.** Retrained ablations were not run, so this is evidence about the trained model only.
- **No variant position column.** The dataset has none, so the demo assumes the variant sits at the window centre.
- **Rescue is not biology.** Silent edits move the score a lot, which shows model sensitivity, not reduced real-world risk. The true reading frame is unknown, so the frame with the fewest stop codons is used.
- **The baseline notebook is not a fair comparison.** It used a different split and logged accuracy only.
- **Dataset class labels.** Raw classes 0-3 are collapsed to pathogenic (2, 3) versus benign (0, 1); see the Project tab's dataset card.

## Where the code differs from the project proposal

| Item | Proposal | As built |
|---|---|---|
| Network | Plain 2-layer BiLSTM, hidden 64, dropout 0.3 | 2 conv layers + 1-layer BiLSTM (hidden 96) + attention pooling |
| Input | 4 channels (one-hot) | 5 channels (one-hot + centre Gaussian) |
| UI | Streamlit | FastAPI backend with a plain HTML/JS dashboard |
| Saliency | Sum or max over the 4 base channels | Both offered; the notebook's 5-channel sum is also offered |

The app's Project tab carries the full claims-versus-evidence table.

## Ethics and safety

Predictions are not medical advice and must not be used for diagnosis or treatment decisions. The data is a public research benchmark; no patient-level or personal data is stored here. Silent-edit results are exploratory model behaviour, not evidence that any edit is safe in a living system.

## Repository map

```
MotifX_2.ipynb           training notebook for the shipped model
motifix-app/
  backend/               model.py (network, inference, saliency, ISM, rescue search), app.py (FastAPI)
  frontend/              index.html, style.css, app.js (no build step)
  data/                  model.pt, metrics.json, extras.json, samples.json, baseline_notebook.json
  samples/               sample_batch.csv for the Batch tab
  scripts/               precompute_extras.py, parse_notebook_baseline.py (regenerate the precomputed evidence)
  tests/                 test_smoke.py
  requirements.txt, requirements-dev.txt
```

## Data and licence

Data: ExomeBench `pathogenic_variant` task (`cerebras/exome_bench` on Hugging Face), **CC BY-NC 4.0**, so anything built on it is non-commercial. The parquet files are not committed; download them from the dataset page to re-run `scripts/precompute_extras.py`.
Code licence: `[Fill in from project records]` (choose one before making the repository public).
