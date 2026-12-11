#!/usr/bin/env python3
"""Vérifie que bun.lock (utilisé par Lovable) installe les mêmes versions directes que package-lock.json (npm, CI, VPS).

npm reste la référence : en cas d'écart, régénérer bun.lock depuis package-lock.json :
    rm bun.lock && bun install --lockfile-only
(Bun migre alors package-lock.json au lieu de résoudre à nouveau.) Sort avec le code 1 si une dépendance directe diffère.
"""
import json
import re
import sys
from pathlib import Path

root = Path(sys.argv[1] if len(sys.argv) > 1 else ".")
npm = json.loads((root / "package-lock.json").read_text())["packages"]
bun = json.loads(re.sub(r",(\s*[}\]])", r"\1", (root / "bun.lock").read_text()))["packages"]
manifest = json.loads((root / "package.json").read_text())
direct = {**manifest.get("dependencies", {}), **manifest.get("devDependencies", {})}

gaps = []
for name in sorted(direct):
    expected = npm.get(f"node_modules/{name}", {}).get("version")
    entry = bun.get(name)
    actual = entry[0].rsplit("@", 1)[1] if entry else None
    if expected != actual:
        gaps.append(f"{name}: npm {expected} / bun {actual}")

print(f"{len(direct)} dépendances directes comparées, {len(gaps)} écart(s).")
for gap in gaps:
    print("  " + gap)
sys.exit(1 if gaps else 0)
