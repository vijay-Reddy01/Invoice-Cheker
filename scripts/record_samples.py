"""Packages two stand-in reads (made by Claude models, not by the app's Gemini models) for sample mode."""
import json, pathlib
root = pathlib.Path(__file__).resolve().parent.parent
a = json.loads((root / "test/standin-read-A.json").read_text())
b = json.loads((root / "test/standin-read-B.json").read_text())
a["09"] = json.loads((root / "test/standin-fax-A.json").read_text())
b["09"] = json.loads((root / "test/standin-fax-B.json").read_text())
for s in json.loads((root / "test/truth.json").read_text()):
    out = dict(file=s["file"], source="recorded reading by two Claude models, not a live call. Upload a file to use the live models.",
               extraction=a[s["id"]], secondRead=b[s["id"]])
    (root / f"public/samples/{s['id']}.json").write_text(json.dumps(out, indent=1))
