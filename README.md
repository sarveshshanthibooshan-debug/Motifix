# Motifix

Motifix scores 100 bp DNA windows as **pathogenic** or **benign** and explains each score. It is a research prototype built for a group project: a 1D CNN + BiLSTM trained on the ExomeBench `pathogenic_variant` task, with a dashboard that runs the real model.

> Research prototype. Not a clinical or diagnostic tool.

## What it does

- **Overview**: risk score, decision margin, per-base saliency, and an in-silico rescue search that tries synonymous edits and re-scores them.
- **Interpret**: in-silico mutagenesis heatmap (all 300 single-base substitutions) with CSV export.
- **Benchmark**: ROC, PR, confusion matrix, calibration, threshold sweep, training curve, baselines, input ablations.
- **Batch**: score a CSV or FASTA file (up to 5,000 sequences) and export the results.
- **Project**: research questions, hypothesis, claims checked against evidence, and limitations.

## Run it

Needs Python 3.10 or newer. From the repository root:

```bash
cd motifix-app
python -m venv .venv
# macOS or Linux:   source .venv/bin/activate
# Windows:          .venv\Scripts\activate
pip install -r requirements.txt
python -m uvicorn backend.app:app --port 8000
```

On Windows PowerShell, if activation is blocked, skip it and call the venv directly:

```powershell
cd motifix-app
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe -m uvicorn backend.app:app --port 8000
```

Then open http://localhost:8000. The first install downloads PyTorch, which takes a few minutes. Details on what is computed live and what is precomputed are in [`motifix-app/README.md`](motifix-app/README.md).

## Model and results

| Item | Value |
|---|---|
| Architecture | Conv1d x2 + BiLSTM (hidden 96) + attention pooling, 213,474 parameters |
| Input | One-hot A/C/G/T plus a Gaussian centre-position channel, 100 bp |
| Decision threshold | 0.395 (chosen on validation MCC) |
| Test set (12,000 rows) | AUC 0.782, accuracy 70.8%, MCC 0.416, F1 0.716 |
| Validation AUC | 0.7745 (epoch 19) |

A gradient-boosting model on k-mer counts reaches about the same accuracy (70.4%), so read scores as a ranking signal rather than a diagnosis. The input ablations show the model relies heavily on the centre-position channel; retrained ablations were not run. See the Benchmark and Project tabs for the full, labelled evidence.

## Repository layout

```
motifix-app/     the web app (backend, frontend, model weights, data, scripts)
MotifX_2.ipynb   training notebook for the model the app serves (epoch-19 checkpoint)
Motifix.html     earlier single-file prototype (legacy)
Copy_of_Motifix.ipynb   earlier baseline notebook (legacy)
```

The legacy files are kept for history. Their embedded numbers predate the final model and threshold, so use `motifix-app` for anything you cite.

## Data and licence

The data is the ExomeBench `pathogenic_variant` task (`cerebras/exome_bench` on Hugging Face), released under **CC BY-NC 4.0**, so anything built on it is non-commercial. The training, validation and test parquet files are not included in this repository; download them from the dataset page. Choose a licence for the code before making the repository public.
