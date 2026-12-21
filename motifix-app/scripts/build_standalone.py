"""Builds motifix_standalone.html: one file that runs the whole app, model included, in the browser. No server needed.
Usage: python scripts/build_standalone.py"""
import json
from pathlib import Path
R = Path(__file__).resolve().parent.parent
html = (R / "frontend" / "index.html").read_text()
css = (R / "frontend" / "style.css").read_text()
app = (R / "frontend" / "app.js").read_text()
data = dict(metrics=json.loads((R / "data/metrics.json").read_text()), samples=json.loads((R / "data/samples.json").read_text()),
            extras=json.loads((R / "data/extras.json").read_text()), baseline=json.loads((R / "data/baseline_notebook.json").read_text()))
engine = (R / "standalone" / "engine.js").read_text(); backend = (R / "standalone" / "backend.js").read_text()
html = html.replace('<link rel="stylesheet" href="style.css">', "<style>\n" + css + "\n</style>")
html = html.replace('<script src="app.js"></script>',
    "<script>window.__DATA__=" + json.dumps(data, separators=(",", ":")) + ";</script>\n<script id=\"engine-src\">\n" + engine + "\n</script>\n<script>\n" + backend + "\n</script>\n<script>\n" + app + "\n</script>")
html = html.replace("Motifix is a research assistant, not a diagnostic system.", "This single file runs the model in your browser (a JavaScript port of the PyTorch network), and nothing is uploaded. Motifix is a research assistant, not a diagnostic system.")
(R / "motifix_standalone.html").write_text(html)
print(len(html) // 1024, "KB")
