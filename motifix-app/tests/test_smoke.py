"""Smoke tests. Run from motifix-app/:  python -m pytest -q
They load the real model and call the real API; no network and no dataset needed."""
import io, json, sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT))
from backend.app import app  # noqa: E402

client = TestClient(app)
SAMPLES = json.loads((ROOT / "data" / "samples.json").read_text())


def test_health_reports_model():
    r = client.get("/api/health").json()
    assert r["status"] == "ready" and r["params"] == 213474 and r["threshold"] == pytest.approx(0.395)


@pytest.mark.parametrize("path", ["/api/metrics", "/api/samples", "/api/extras"])
def test_static_endpoints(path):
    assert client.get(path).status_code == 200


@pytest.mark.parametrize("s", SAMPLES, ids=[s["row"] for s in map(lambda x: {"row": str(x["row"])}, SAMPLES)])
def test_samples_reproduce_stored_probability(s):
    r = client.post("/api/predict", json={"sequence": s["seq"]}).json()
    assert r["prob"] == pytest.approx(s["prob"], abs=1e-4)          # live model equals the value stored from the notebook run
    assert r["call"] == ("Pathogenic" if r["prob"] >= r["threshold"] else "Benign")
    assert len(r["saliency"]) == 100 and len(r["ism"]) == 100


def test_rescue_edits_never_change_the_protein():
    for mode in ("notebook", "document", "extended"):
        r = client.post("/api/predict", json={"sequence": SAMPLES[0]["seq"], "mode": mode}).json()["silent"]
        assert all(c["aa_changes"] == 0 for c in r["candidates"])


@pytest.mark.parametrize("bad", ["", "ACGT", "ACGT" * 24 + "NNNN"])
def test_bad_input_is_a_readable_422(bad):
    r = client.post("/api/predict", json={"sequence": bad})
    assert r.status_code == 422 and r.json()["detail"]


def test_batch_sample_file_flags_invalid_rows():
    f = (ROOT / "samples" / "sample_batch.csv").read_bytes()
    r = client.post("/api/batch", files={"file": ("sample_batch.csv", io.BytesIO(f), "text/csv")}).json()
    assert r["n"] == 7 and r["invalid"] == 2


def test_batch_rejects_wrong_file_type():
    r = client.post("/api/batch", files={"file": ("x.docx", io.BytesIO(b"x"), "application/octet-stream")})
    assert r.status_code == 422
