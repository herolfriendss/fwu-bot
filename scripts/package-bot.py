#!/usr/bin/env python3
"""Build the source-only PND Assist bot archive from Git-tracked sources."""
import os
from pathlib import Path, PurePosixPath
import subprocess
import zipfile

ROOT = Path(__file__).resolve().parent.parent
BOT = ROOT / "bot"
OUT = ROOT / "public" / "downloads" / "bot-oracle.zip"
EXCLUDED_DIRS = {
    ".git", "node_modules", "data", "coverage", ".cache", ".output",
    ".vite", ".nitro", "dist", "build", "tmp", "temp",
}
EXCLUDED_SUFFIXES = {".sqlite", ".sqlite3", ".db", ".log", ".zip", ".tar", ".gz"}
ALWAYS_INCLUDE = {"image/atlas.bin.gz"}
SHARED_FILES = (
    "src/lib/slash-commands.ts",
    "src/lib/bot-profiles.ts",
    "src/lib/monobot-slash.ts",
)


def collect_files(root=ROOT):
    """Return only tracked bot sources and the explicit shared-source allowlist."""
    bot = root / "bot"
    if not (bot / "index.js").is_file() or not (bot / "package.json").is_file():
        raise SystemExit("Racine bot invalide : index.js ou package.json absent.")
    try:
        result = subprocess.run(
            ["git", "ls-files", "-z", "--cached", "--", "bot", *SHARED_FILES],
            cwd=root, check=True, stdout=subprocess.PIPE, stderr=subprocess.PIPE,
        )
    except (OSError, subprocess.CalledProcessError) as error:
        raise SystemExit("Impossible de lire l'allowlist des sources suivies par Git.") from error

    tracked = [os.fsdecode(item) for item in result.stdout.split(b"\0") if item]
    tracked_set = set(tracked)
    required = {"bot/index.js", "bot/package.json", *SHARED_FILES}
    missing = sorted(required - tracked_set)
    if missing:
        raise SystemExit("Sources requises absentes de l'allowlist Git : " + ", ".join(missing))

    files = []
    for relative in tracked:
        source = root / relative
        if relative.startswith("bot/"):
            rel = PurePosixPath(relative).relative_to("bot")
            if any(part in EXCLUDED_DIRS for part in rel.parts):
                continue
            name = rel.name
            if name == ".env" or (name.startswith(".env.") and name != ".env.example"):
                continue
            if name in {".connected", ".session-wait"}:
                continue
            if rel.as_posix() not in ALWAYS_INCLUDE and source.suffix.lower() in EXCLUDED_SUFFIXES:
                continue
            if name.endswith((".pem", ".key", ".p12", ".pfx")):
                continue
            if rel.as_posix() == "config/bots.json":
                continue
            archive_name = rel.as_posix()
        else:
            archive_name = PurePosixPath(relative).name

        if source.is_symlink():
            raise SystemExit(f"Source symbolique refusée : {relative}")
        if not source.is_file():
            raise SystemExit(f"Source suivie par Git absente : {relative}")
        files.append((source, archive_name))

    names = [name for _, name in files]
    if len(names) != len(set(names)):
        raise SystemExit("Chemins en double dans l'archive.")
    return files


def build_archive():
    files = collect_files()
    OUT.parent.mkdir(parents=True, exist_ok=True)
    with zipfile.ZipFile(OUT, "w", zipfile.ZIP_DEFLATED) as archive:
        for source, name in files:
            archive.write(source, name)

    with zipfile.ZipFile(OUT) as archive:
        bad = archive.testzip()
        if bad:
            raise SystemExit(f"CRC invalide : {bad}")
        entries = archive.namelist()
        forbidden = [
            name for name in entries
            if any(part in EXCLUDED_DIRS for part in PurePosixPath(name).parts)
            or name == ".env"
            or (PurePosixPath(name).name.startswith(".env.") and PurePosixPath(name).name != ".env.example")
            or PurePosixPath(name).name.endswith((".pem", ".key", ".p12", ".pfx"))
            or name == "config/bots.json"
            or (PurePosixPath(name).suffix.lower() in EXCLUDED_SUFFIXES and name not in ALWAYS_INCLUDE)
        ]
        if forbidden:
            raise SystemExit("Fichiers interdits dans l'archive : " + ", ".join(forbidden))
        names = [name for _, name in files]
        if len(entries) != len(names) or set(entries) != set(names):
            raise SystemExit("Le contenu de l'archive ne correspond pas à l'allowlist.")

    print(f"Archive source-only créée : {OUT}")
    print(f"Entrées : {len(files)} | Taille : {OUT.stat().st_size} octets | CRC : OK")


if __name__ == "__main__":
    build_archive()
