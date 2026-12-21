# Motifix dashboard

A local web app around the trained MotifX CNN-BiLSTM (`MotifX_2.ipynb`, epoch-19 checkpoint, validation AUC 0.7745).
It scores 100 bp DNA windows as pathogenic or benign and explains each score.

## Run it

Needs Python 3.10 or newer.

```bash
cd motifix-app
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate (or call .venv\Scripts\python.exe directly)
pip install -r requirements.txt
python -m uvicorn backend.app:app --port 8000
```

Open http://localhost:8000

## What is real and what is precomputed

| Where | Source |
|---|---|
| Risk score, saliency, in-silico mutagenesis, silent-edit search, Batch tab | Computed live by the PyTorch model in `data/model.pt` |
| Benchmark tab (ROC, PR, confusion matrix, calibration, threshold sweep, distribution) | Computed once from the 12,000-row `test.parquet`, saved in `data/metrics.json` |
| Training curve | Parsed from the epoch log in the notebook output |
| Baselines | Majority class (from test labels); gradient boosting on k-mer counts, trained on the train split |
| Rescue engines (proposal Step 4, notebook, extended), before-and-after panel | Computed live: edited sequences are re-scored and re-explained by the same model |
| Benchmark: input ablations, saliency vs variant site, rescue-engine evaluation | Precomputed once by `scripts/precompute_extras.py` into `data/extras.json` |
| Project tab | Text from the proposal and presentation script; every number is computed, and each claim carries a status |
| One-click samples | Four real rows from `test.parquet` (`data/samples.json`) |

## Re-generating the precomputed evidence

```bash
python scripts/precompute_extras.py train.parquet dev.parquet test.parquet   # about 2 minutes on a laptop CPU
python scripts/parse_notebook_baseline.py Copy_of_Motifix.ipynb              # baseline log (that notebook is no longer in the repo; see git history)
```

## Layout

```
scripts/           precompute_extras.py, parse_notebook_baseline.py
backend/model.py   network (exact notebook architecture), inference, saliency, ISM, silent-edit search
backend/app.py     FastAPI: /api/predict /api/batch /api/metrics /api/samples /api/health
frontend/          index.html, style.css, app.js (no build step)
data/              model.pt, metrics.json, samples.json, extras.json, baseline_notebook.json
```

## Verify

```bash
pip install -r requirements-dev.txt
python -m pytest -q          # 14 tests against the real model
```

`samples/sample_batch.csv` is ready to upload in the Batch tab (5 valid rows, 2 deliberately invalid).

## Inputs

* Single sequence: A/C/G/T only, exactly 100 bp (longer input uses the central 100 bp; FASTA headers are ignored).
* Batch: CSV (a `sequence` column, or last column), FASTA, or one sequence per line; up to 5,000.

## Caveats

Data is ExomeBench `pathogenic_variant` (CC BY-NC 4.0, non-commercial). Test accuracy is about 70.8%, AUC 0.78. A plain k-mer gradient-boosting model reaches about the same accuracy, so read scores as a ranking signal. Research prototype, not a clinical tool.
