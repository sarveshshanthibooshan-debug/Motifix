"""Computes the evidence shown in the dashboard's Benchmark / Project tabs, straight from the model and the parquet files.
Usage:  python scripts/precompute_extras.py train.parquet dev.parquet test.parquet
Writes data/extras.json. Everything here is computed, nothing is typed in by hand."""
import sys, json, time
from pathlib import Path
import numpy as np, pandas as pd, torch
sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from backend.model import Predictor, encode, silent_search, protein, tr, SYN
from sklearn.metrics import roc_auc_score, matthews_corrcoef

tr_p, dv_p, te_p = sys.argv[1:4]
P = Predictor(); T = P.threshold; rng = np.random.default_rng(0)
out = {}

# ---- 1. data card -------------------------------------------------------------------
card = {}
for name, path in (("train", tr_p), ("dev", dv_p), ("test", te_p)):
    d = pd.read_parquet(path); seq = d.sequence.str.upper()
    raw = d.label.value_counts().sort_index()
    card[name] = dict(n=len(d), raw={int(k): int(v) for k, v in raw.items()}, pos=float((d.label >= 2).mean()),
                      lengths={int(k): int(v) for k, v in seq.str.len().value_counts().items()},
                      non_acgt=int((~seq.str.fullmatch("[ACGT]+")).sum()))
out["data"] = card
test = pd.read_parquet(te_p); tseq = test.sequence.str.upper().tolist(); ty = (test.label.values >= 2).astype(int)
clean = [i for i, s in enumerate(tseq) if set(s) <= set("ACGT")]

# ---- 2. inference-time ablations on the full test split ------------------------------
def encode_tol(seqs):
    X = np.zeros((len(seqs), 5, 100), np.float32); M = {"A": 0, "C": 1, "G": 2, "T": 3}
    for i, s in enumerate(seqs):
        for j, c in enumerate(s[:100]):
            if c in M: X[i, M[c], j] = 1
    X[:, 4, :] = np.exp(-((np.arange(100) - 49.5) ** 2) / 200); return torch.from_numpy(X)
@torch.no_grad()
def score(X):
    return np.concatenate([torch.sigmoid(P.net(X[i:i + 1000])).numpy() for i in range(0, len(X), 1000)])
X0 = encode_tol(tseq)
def variant(f):
    X = X0.clone(); f(X); return X
def shuffle(X):
    for i in range(len(X)):
        X[i, :4] = X[i, :4][:, torch.from_numpy(rng.permutation(100))]
abl = [("Full model, unmodified input", X0),
       ("Centre-position channel zeroed", variant(lambda X: X[:, 4].zero_())),
       ("Bases outside the central 50 bp masked", variant(lambda X: (X[:, :4, :25].zero_(), X[:, :4, 75:].zero_()))),
       ("Central 10 bp (idx 45 to 54) masked", variant(lambda X: X[:, :4, 45:55].zero_())),
       ("Bases shuffled within each window", variant(shuffle))]
rows = []
for name, X in abl:
    p = score(X); h = p >= T
    rows.append(dict(name=name, auc=float(roc_auc_score(ty, p)), acc=float((h == ty).mean()), mcc=float(matthews_corrcoef(ty, h)), pos_frac=float(h.mean())))
    print(rows[-1], flush=True)
out["ablation"] = dict(n=len(ty), rows=rows)

# ---- 3. saliency vs the variant site (assumed to be the window centre) -----------------
idx = rng.choice(clean, 3000, replace=False); sel = [tseq[i] for i in idx]
res = {}
for agg in ("sum4", "max4", "sum5"):
    S = np.concatenate([P.saliency_batch(sel[i:i + 500], agg) for i in range(0, len(sel), 500)])
    peak = S.argmax(1); mass = S[:, 45:55].sum(1) / S.sum(1)
    res[agg] = dict(profile=S.mean(0).round(4).tolist(), peak_within5=float((np.abs(peak - 49.5) <= 5).mean()),
                    peak_within2=float((np.abs(peak - 49.5) <= 2).mean()), mass_central10=float(mass.mean()))
    print(agg, {k: v for k, v in res[agg].items() if k != "profile"}, flush=True)
out["saliency"] = dict(n=len(sel), uniform_mass=0.10, centre_idx=[49, 50], by_agg=res)

# ---- 4. rescue engine evaluation on test sequences the model calls pathogenic ----------
probs = score(encode_tol([tseq[i] for i in clean])); called = [clean[k] for k in np.where(probs >= T)[0]]
pick = rng.choice(called, 400, replace=False); cs = [tseq[i] for i in pick]
def frame_of(s): return min((protein(s, f).count("*"), f) for f in (0, 1, 2))[1]
def evaluate(mode, exclude_centre):
    drops, n_ok, flips, big, orig_l, best_l = [], 0, 0, 0, [], []
    for s in cs:
        sal = P.saliency(s); r = silent_search(P, s, sal, frame_of(s), mode, "sum4", exclude_centre)
        if not r["candidates"]: continue
        b = r["candidates"][0]; n_ok += 1; d = r["orig"] - b["prob"]
        drops.append(d); orig_l.append(r["orig"]); best_l.append(b["prob"])
        flips += b["prob"] < T; big += d > 0.2
    drops = np.array(drops)
    return dict(mode=mode, exclude_centre=exclude_centre, n=len(cs), with_candidate=n_ok, orig_median=float(np.median(orig_l)),
                best_median=float(np.median(best_l)), drop_median=float(np.median(drops)), drop_mean=float(drops.mean()),
                pct_lower=float((drops > 0).mean()), pct_flip=float(flips / n_ok), pct_big=float(big / n_ok))
def evaluate_random(k):
    """Control: random protein-preserving single-nucleotide synonymous edits, best of k."""
    drops = []
    for s in cs:
        f = frame_of(s); pool = []
        for st in range(f, 98, 3):
            c = s[st:st + 3]; a = tr(c)
            if a == "*": continue
            for alt in SYN[a]:
                if sum(x != y for x, y in zip(alt, c)) == 1: pool.append(s[:st] + alt + s[st + 3:])
        if not pool: continue
        pick_ = [pool[i] for i in rng.choice(len(pool), min(k, len(pool)), replace=False)]
        pr = P.prob(pick_); drops.append(float(P.prob([s])[0] - pr.min()))
    d = np.array(drops); return dict(mode=f"random best-of-{k}", n=len(cs), with_candidate=len(d), drop_median=float(np.median(d)),
                                      drop_mean=float(d.mean()), pct_lower=float((d > 0).mean()))
resc = []
for mode, ex in (("document", False), ("document", True), ("notebook", False), ("notebook", True), ("extended", True)):
    t0 = time.time(); resc.append(evaluate(mode, ex)); print(resc[-1], round(time.time() - t0), "s", flush=True)
ctrl = [evaluate_random(1), evaluate_random(9)]; print(ctrl, flush=True)
out["rescue"] = dict(n=len(cs), threshold=T, frame_rule="frame with the fewest stop codons", saliency="sum4", engines=resc, random_control=ctrl)
json.dump(out, open(Path(__file__).resolve().parent.parent / "data" / "extras.json", "w"))
print("DONE")
