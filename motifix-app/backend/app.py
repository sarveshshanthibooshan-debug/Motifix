"""MotifX dashboard backend. Run:  uvicorn backend.app:app --port 8000"""
import io, json, re, time
from pathlib import Path
from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.responses import FileResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel
from .model import Predictor, DATA

ROOT = Path(__file__).resolve().parent.parent
app = FastAPI(title="MotifX")
pred = Predictor()
METRICS = json.loads((DATA / "metrics.json").read_text())
SAMPLES = json.loads((DATA / "samples.json").read_text())


def clean(raw: str):
    """Validate and normalise one sequence. Returns (seq, note); raises ValueError with a readable message."""
    t = "".join(l for l in raw.splitlines() if not l.strip().startswith(">"))
    t = re.sub(r"\s+", "", t).upper()
    if not t: raise ValueError("Paste a 100 bp sequence or pick a sample.")
    bad = re.search(r"[^ACGT]", t)
    if bad: raise ValueError(f'Only A, C, G, T are accepted. Found "{bad.group()}" at position {bad.start() + 1}.')
    if len(t) < 100: raise ValueError(f"The model reads exactly 100 bp. You entered {len(t)}; add {100 - len(t)} more.")
    note = ""
    if len(t) > 100:
        s = (len(t) - 100) // 2; t = t[s:s + 100]; note = "Input was longer than 100 bp; the central 100 bp were used."
    return t, note


class Req(BaseModel):
    sequence: str
    frame: int = -1
    mode: str = "notebook"          # notebook | document | extended
    saliency: str = "sum4"          # sum4 | max4 | sum5
    exclude_centre: bool = False


@app.get("/api/health")
def health():
    return dict(status="ready", params=pred.params, threshold=pred.threshold, model=METRICS["name"])


@app.get("/api/metrics")
def metrics(): return METRICS


@app.get("/api/extras")
def extras():
    f = DATA / "extras.json"
    if not f.exists(): raise HTTPException(404, "extras.json not generated yet. Run scripts/precompute_extras.py.")
    out = json.loads(f.read_text())
    b = DATA / "baseline_notebook.json"
    if b.exists(): out["baseline_notebook"] = json.loads(b.read_text())
    return out


@app.get("/api/samples")
def samples(): return SAMPLES


@app.exception_handler(Exception)
async def runtime_error(request, exc):
    from fastapi.responses import JSONResponse
    return JSONResponse(status_code=500, content={"detail": "The model could not score this input (" + type(exc).__name__ + "). Check the sequence and options, then try again."})


@app.post("/api/predict")
def predict(r: Req):
    from .model import silent_search, MODES
    try: seq, note = clean(r.sequence)
    except ValueError as e: raise HTTPException(422, str(e))
    if r.frame not in (-1, 0, 1, 2): raise HTTPException(422, "Reading frame must be auto, 0, 1 or 2.")
    if r.mode not in MODES: raise HTTPException(422, "Rescue mode must be one of: " + ", ".join(MODES) + ".")
    if r.saliency not in pred.SAL_AGG: raise HTTPException(422, "Saliency must be one of: " + ", ".join(pred.SAL_AGG) + ".")
    frame, auto = r.frame, r.frame == -1
    if auto:  # the frame with the fewest stop codons (ties: lowest frame)
        from .model import protein
        frame = min((protein(seq, f).count("*"), f) for f in (0, 1, 2))[1]
    t0 = time.perf_counter()
    p = float(pred.prob([seq])[0])
    sal = pred.saliency(seq, r.saliency)
    ism = pred.ism(seq)
    sil = silent_search(pred, seq, sal, frame, r.mode, r.saliency, r.exclude_centre); sil['auto'] = auto
    return dict(seq=seq, note=note, prob=p, call="Pathogenic" if p >= pred.threshold else "Benign",
                threshold=pred.threshold, saliency=sal, ism=ism, silent=sil,
                ms=round((time.perf_counter() - t0) * 1000, 1))


@app.post("/api/batch")
async def batch(file: UploadFile = File(...)):
    """CSV (sequence column or one per line), FASTA or plain text. Max 5,000 sequences."""
    ext = (file.filename or "").lower().rsplit(".", 1)[-1]
    if ext not in ("csv", "tsv", "txt", "fa", "fasta", "fna"):
        raise HTTPException(422, f"Unsupported file type .{ext}. Use CSV, TSV, TXT or FASTA.")
    raw = await file.read()
    if not raw.strip(): raise HTTPException(422, "The file is empty.")
    if b"\x00" in raw[:2000]: raise HTTPException(422, "This looks like a binary file, not text. Use CSV, TSV, TXT or FASTA.")
    txt = raw.decode("utf-8", "ignore")
    recs = []
    if txt.lstrip().startswith(">"):
        for blk in txt.split(">")[1:]:
            h, *rest = blk.splitlines(); recs.append((h.split()[0] if h.strip() else f"seq{len(recs)+1}", "".join(rest)))
    else:
        for i, line in enumerate(l for l in txt.splitlines() if l.strip()):
            parts = [x.strip() for x in re.split(r"[,\t;]", line)]
            if i == 0 and not re.fullmatch(r"[ACGTacgt]+", parts[-1]) and any(k in line.lower() for k in ("seq", "id")): continue
            s = max(parts, key=len); recs.append((parts[0] if len(parts) > 1 else f"seq{len(recs)+1}", s))
    if not recs: raise HTTPException(422, "No sequences found in the file.")
    if len(recs) > 5000: raise HTTPException(422, "At most 5,000 sequences per file.")
    ok, rows = [], []
    for name, raw in recs:
        try: s, note = clean(raw); ok.append((name, s, note))
        except ValueError as e: rows.append(dict(id=name, sequence=raw[:100], prob=None, call="Invalid", note=str(e)))
    pr = pred.prob([s for _, s, _ in ok]) if ok else []
    for (name, s, note), p in zip(ok, pr):
        rows.append(dict(id=name, sequence=s, prob=float(p), call="Pathogenic" if p >= pred.threshold else "Benign", note=note))
    return dict(rows=rows, n=len(rows), invalid=sum(r["call"] == "Invalid" for r in rows))


app.mount("/", StaticFiles(directory=ROOT / "frontend", html=True), name="static")
