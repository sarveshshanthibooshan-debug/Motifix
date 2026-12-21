"""Parses the printed training log of the original plain-BiLSTM notebook (Copy_of_Motifix.ipynb) into data/baseline_notebook.json.
Usage: python scripts/parse_notebook_baseline.py Copy_of_Motifix.ipynb"""
import json, re, sys
from pathlib import Path
nb = json.load(open(sys.argv[1])); runs = []
for c in nb["cells"]:
    for o in c.get("outputs", []):
        ep = []
        for l in "".join(o.get("text", [])).split("\n"):
            m = re.match(r"Epoch (\d+)/(\d+) \|(?: LR: [\d.]+ \|)? Loss: ([\d.]+) \| Train Acc: ([\d.]+)% \| Val Acc: ([\d.]+)%", l)
            if m: ep.append(dict(epoch=int(m[1]), of=int(m[2]), loss=float(m[3]), train_acc=float(m[4]) / 100, val_acc=float(m[5]) / 100))
        if ep: runs.append(ep)
json.dump(dict(runs=runs), open(Path(__file__).resolve().parent.parent / "data" / "baseline_notebook.json", "w"))
print([(len(r), r[-1]["epoch"], r[-1]["of"], r[-1]["val_acc"]) for r in runs])
