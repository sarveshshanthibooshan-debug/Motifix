"""MotifX CNN-BiLSTM: exact architecture from MotifX_2.ipynb, plus inference helpers."""
import json, time, re
from pathlib import Path
import numpy as np, torch, torch.nn as nn

DATA = Path(__file__).resolve().parent.parent / "data"
BASES = "ACGT"
IDX = {b: i for i, b in enumerate(BASES)}
CENTRE = np.exp(-((np.arange(100) - 49.5) ** 2) / 200).astype(np.float32)  # 5th input channel


class Net(nn.Module):
    def __init__(s, cc=96, h=96, d=0.35):
        super().__init__()
        s.conv = nn.Sequential(nn.Conv1d(5, 64, 7, padding=3), nn.BatchNorm1d(64), nn.GELU(),
                               nn.Conv1d(64, cc, 5, padding=2), nn.BatchNorm1d(cc), nn.GELU(), nn.Dropout(d * .5))
        s.lstm = nn.LSTM(cc, h, batch_first=True, bidirectional=True)
        s.attn = nn.Sequential(nn.Linear(2 * h, h), nn.Tanh(), nn.Linear(h, 1))
        s.head = nn.Sequential(nn.Dropout(d), nn.Linear(2 * h, 64), nn.GELU(), nn.Dropout(d), nn.Linear(64, 1))

    def forward(s, x):
        x = s.conv(x).transpose(1, 2)
        h, _ = s.lstm(x)
        w = torch.softmax(s.attn(h).squeeze(-1), 1)
        return s.head((h * w.unsqueeze(-1)).sum(1)).squeeze(-1)  # logit


def encode(seqs):
    X = np.zeros((len(seqs), 5, 100), np.float32)
    for i, s in enumerate(seqs):
        for j, c in enumerate(s):
            X[i, IDX[c], j] = 1
    X[:, 4, :] = CENTRE
    return torch.from_numpy(X)


class Predictor:
    def __init__(self):
        torch.set_num_threads(2)
        ck = torch.load(DATA / "model.pt", map_location="cpu")
        self.net = Net()
        self.net.load_state_dict(ck["state_dict"])
        self.net.eval()
        self.threshold = float(ck["threshold"])
        self.params = sum(p.numel() for p in self.net.parameters())

    @torch.no_grad()
    def prob(self, seqs, bs=512):
        out = []
        for i in range(0, len(seqs), bs):
            out.append(torch.sigmoid(self.net(encode(seqs[i:i + bs]))).numpy())
        return np.concatenate(out) if out else np.array([])

    SAL_AGG = ("sum4", "max4", "sum5")  # see saliency_batch

    def saliency_batch(self, seqs, agg="sum4"):
        """Gradient saliency |d logit / d input|, normalised to [0,1] per sequence.
        sum4: sum over the 4 nucleotide channels      (document, Step 3: "max-pool or sum across the 4 channels")
        max4: max over the 4 nucleotide channels      (document, alternative)
        sum5: sum over all 5 channels incl. the centre-prior channel (what MotifX_2.ipynb computes)
        Samples are independent in eval mode, so one backward pass over the batch gives every per-sample gradient."""
        if agg not in self.SAL_AGG: raise ValueError("Unknown saliency aggregation.")
        x = encode(seqs).requires_grad_(True)
        self.net(x).sum().backward()
        g = x.grad.abs()
        g = g[:, :4].sum(1) if agg == "sum4" else g[:, :4].max(1).values if agg == "max4" else g.sum(1)
        g = g / (g.max(1, keepdim=True).values + 1e-12)
        return g.detach().numpy()

    def saliency(self, seq, agg="sum4"):
        return self.saliency_batch([seq], agg)[0].tolist()

    def ism(self, seq):
        """In-silico mutagenesis: probability of all 3 substitutions at each of 100 positions. None = reference base."""
        muts, key = [], []
        for p in range(100):
            for b in BASES:
                if b != seq[p]:
                    muts.append(seq[:p] + b + seq[p + 1:]); key.append((p, IDX[b]))
        pr = self.prob(muts)
        grid = [[None] * 4 for _ in range(100)]
        for (p, b), v in zip(key, pr):
            grid[p][b] = float(v)
        return grid


# ---- silent (synonymous) codon edits ------------------------------------------------
AA = "FFLLSSSSYY**CC*WLLLLPPPPHHQQRRRRIIIMTTTTNNKKSSRRVVVVAAAADDEEGGGG"
BS = "TCAG"
def tr(c): return AA[BS.index(c[0]) * 16 + BS.index(c[1]) * 4 + BS.index(c[2])]
SYN = {}
for a in BS:
    for b in BS:
        for c in BS:
            SYN.setdefault(tr(a + b + c), []).append(a + b + c)

def protein(s, f): return "".join(tr(s[i:i + 3]) for i in range(f, len(s) - 2, 3))

def n_changes(a, b): return sum(x != y for x, y in zip(a, b))
MODES = ("notebook", "document", "extended")


def silent_search(pred, seq, sal, frame, mode="notebook", agg="sum4", exclude_centre=False, top_n=8, rng=None):
    """Protein-preserving codon edits, then re-scoring with the model.
    document : Step 4 of the proposal. Take the peak-saliency base, edit its codon, try every synonymous codon, keep the lowest risk.
    notebook : MotifX_2.ipynb. Every single-nucleotide synonymous edit whose changed base is among the 30 most salient positions.
    extended : beyond the document. Best swap at each of the 6 most salient codons, then combinations of the best swaps.
    Stop codons are never edited. Optionally exclude codons overlapping the variant site (0-based 48-50)."""
    orig = float(pred.prob([seq])[0]); P0 = protein(seq, frame)
    editable = []
    for f in range(frame, 98, 3):
        a = tr(seq[f:f + 3])
        if a == "*" or len(SYN[a]) < 2: continue
        if exclude_centre and f <= 50 and f + 2 >= 48: continue
        editable.append(f)
    def apply(edits):
        s = seq
        for e in edits: s = s[:e["pos"]] + e["to"] + s[e["pos"] + 3:]
        return s
    def single(f, alt): return [{"pos": f, "from": seq[f:f + 3], "to": alt, "aa": tr(seq[f:f + 3])}]
    sets, peak = [], None
    if mode == "document" and editable:
        order = sorted(range(100), key=lambda i: -sal[i])
        owner = {i: f for f in editable for i in (f, f + 1, f + 2)}
        peak = next((i for i in order if i in owner), None)
        if peak is not None:
            f = owner[peak]; sets = [single(f, a) for a in SYN[tr(seq[f:f + 3])] if a != seq[f:f + 3]]
    elif mode == "notebook":
        top = set(sorted(range(100), key=lambda i: -sal[i])[:30])
        for f in editable:
            c = seq[f:f + 3]
            for a in SYN[tr(c)]:
                d = [j for j in range(3) if a[j] != c[j]]
                if len(d) == 1 and f + d[0] in top: sets.append(single(f, a))
    elif mode == "extended":
        sites = sorted(editable, key=lambda f: -(sal[f] + sal[f + 1] + sal[f + 2]))[:6]
        sets = [single(f, a) for f in sites for a in SYN[tr(seq[f:f + 3])] if a != seq[f:f + 3]]
    else:
        raise ValueError("Unknown rescue mode.")
    seqs = [apply(e) for e in sets]
    pr = pred.prob(seqs) if seqs else []
    cand = [dict(edits=e, seq=s, prob=float(p)) for e, s, p in zip(sets, seqs, pr) if protein(s, frame) == P0]
    if mode == "extended" and cand:
        best = {}
        for c in cand:
            k = c["edits"][0]["pos"]
            if k not in best or c["prob"] < best[k]["prob"]: best[k] = c
        topc = sorted(best.values(), key=lambda c: c["prob"])[:4]
        combos = [([x for i in ix for x in topc[i]["edits"]]) for ix in ([0, 1], [0, 2], [1, 2], [0, 1, 2], [0, 1, 2, 3]) if max(ix) < len(topc)]
        cs = [apply(e) for e in combos]
        if cs:
            cand += [dict(edits=e, seq=s, prob=float(p)) for e, s, p in zip(combos, cs, pred.prob(cs)) if protein(s, frame) == P0]
    cand.sort(key=lambda c: c["prob"])
    out = cand[:top_n]
    if out:
        sb = pred.saliency_batch([c["seq"] for c in out], agg)
        for c, sv in zip(out, sb):
            c["saliency"] = [round(float(v), 4) for v in sv]
            c["aa_changes"] = n_changes(protein(c["seq"], frame), P0)
            c["bases_changed"] = n_changes(c["seq"], seq)
            c["touches_variant_site"] = any(e["pos"] <= 50 and e["pos"] + 2 >= 48 for e in c["edits"])
            c["protein"] = protein(c["seq"], frame)
    return dict(orig=orig, tested=len(cand), frame=frame, protein=P0, n_codons=len(editable), mode=mode, agg=agg,
                exclude_centre=exclude_centre, peak=peak, candidates=out, stop_in_frame="*" in P0)
