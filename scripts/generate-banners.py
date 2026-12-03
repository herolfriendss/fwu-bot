#!/usr/bin/env python3
"""Generate the Discord monochrome GIF pack from vector artwork.

Run from any directory with Python 3 and ffmpeg (built with librsvg). The
original public/banners/*.gif files are preserved as the audit source; new
artwork is written to public/banners/monochrome/*.gif.
"""

from math import cos, pi
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile


ROOT = Path(__file__).resolve().parent.parent
OUTPUT = ROOT / "public" / "banners" / "monochrome"
WIDTH, HEIGHT = 1024, 192
FRAME_COUNT = 16
FRAME_RATE = 12
OUTPUT_WIDTH, OUTPUT_HEIGHT = 768, 144

CATEGORY_FAMILY = {
    "fwu": "general",
    "communaute": "social",
    "social": "social",
    "jeux": "games",
    "casino": "games",
    "cartes": "cards",
    "tickets": "support",
    "ia": "intelligence",
    "evenements": "system",
    "classement": "analytics",
    "statistiques": "analytics",
    "moderation": "moderation",
    "securite": "guardian",
    "verification": "guardian",
    "verrou": "guardian",
    "musique": "vocal",
    "vocal": "vocal",
    "systeme": "system",
    "roles": "system",
    "automatisation": "automation",
    "economie": "economy",
    "boutique": "economy",
    "live-youtube": "live",
    "live-tiktok": "live",
}

FAMILY_LABELS = {
    "general": "CENTRE DE COMMANDE",
    "guardian": "PROTECTION",
    "moderation": "MODERATION",
    "vocal": "VOCAL",
    "economy": "ECONOMIE",
    "social": "COMMUNAUTE",
    "support": "ASSISTANCE",
    "games": "JEUX",
    "cards": "CARTES",
    "intelligence": "INTELLIGENCE",
    "automation": "AUTOMATISATION",
    "system": "SYSTEME",
    "analytics": "ANALYTICS",
    "live": "EN DIRECT",
}


def icon(family: str) -> str:
    """Minimal vector marks, drawn with the same grayscale stroke system."""
    marks = {
        "general": '<circle cx="0" cy="0" r="35"/><circle cx="0" cy="0" r="18"/><path d="M-48 0h96M0-48v96"/><circle cx="0" cy="0" r="4" fill="#f2f2f4"/>',
        "guardian": '<path d="M0-48 40-31v29c0 25-16 42-40 54C-24 40-40 23-40-2v-29z"/><path d="m-18 0 12 13 25-29"/>',
        "moderation": '<path d="m-36-26 20-20 36 36-20 20zM-7 0 30 37M-42 45h78"/><path d="m-28-34 20-20M-21-19l20-20"/>',
        "vocal": '<path d="M-50 0h10m8-16v32m12-42v52m12-62v72m16-52v32m12-42v52m12-32v12m12-22v32m12-16v0"/>',
        "economy": '<ellipse cx="0" cy="-22" rx="34" ry="13"/><path d="M-34-22v42c0 8 15 15 34 15s34-7 34-15v-42M-34-1c0 8 15 15 34 15s34-7 34-15"/><path d="M0-35v66"/>',
        "social": '<path d="M-42-34h84v55H8L-14 40V21h-28z"/><circle cx="-20" cy="-6" r="3" fill="#ededf0"/><circle cx="0" cy="-6" r="3" fill="#ededf0"/><circle cx="20" cy="-6" r="3" fill="#ededf0"/>',
        "support": '<path d="M-42 8v-9a42 42 0 0 1 84 0v9M-42 8h15v28h-8a7 7 0 0 1-7-7zM42 8H27v28h8a7 7 0 0 0 7-7zM27 39c-7 12-17 16-32 16"/><circle cx="-5" cy="55" r="4" fill="#ededf0"/>',
        "games": '<rect x="-38" y="-38" width="76" height="76" rx="14"/><circle cx="-19" cy="-19" r="5" fill="#ededf0"/><circle cx="19" cy="-19" r="5" fill="#ededf0"/><circle cx="0" cy="0" r="5" fill="#ededf0"/><circle cx="-19" cy="19" r="5" fill="#ededf0"/><circle cx="19" cy="19" r="5" fill="#ededf0"/>',
        "cards": '<rect x="-36" y="-37" width="54" height="73" rx="7" transform="rotate(-12)"/><rect x="-12" y="-37" width="54" height="73" rx="7" transform="rotate(12)"/><path d="m0-16 5 10 11 2-8 8 2 11-10-5-10 5 2-11-8-8 11-2z"/>',
        "intelligence": '<rect x="-30" y="-30" width="60" height="60" rx="8"/><rect x="-12" y="-12" width="24" height="24" rx="4"/><path d="M-18-48v18m18-18v18m18-18v18M-48-18h18m-18 18h18m-18 18h18M18-48v18m18 12H18m30 18H18m-36 0v18m18-18v18m18-18v18"/>',
        "automation": '<path d="M-33-24 0 0l33-24M-33-24v48l33 18 33-18v-48"/><circle cx="-33" cy="-24" r="9"/><circle cx="33" cy="-24" r="9"/><circle cx="-33" cy="24" r="9"/><circle cx="33" cy="24" r="9"/><circle cx="0" cy="0" r="11" fill="#17171b"/>',
        "system": '<path d="M-8-47h16l4 14 12 5 12-7 11 11-7 12 5 12 14 4v16l-14 4-5 12 7 12-11 11-12-7-12 5-4 14H-8l-4-14-12-5-12 7-11-11 7-12-5-12-14-4v-16l14-4 5-12-7-12 11-11 12 7 12-5z"/><circle cx="0" cy="0" r="17"/>',
        "analytics": '<path d="M-44 42V-42M-44 42h91M-28 25V5m22 20v-42m22 42V-4m22 29v-58"/><path d="m-30-9 24-19 22 10 24-27"/><circle cx="40" cy="-45" r="5" fill="#ededf0"/>',
        "live": '<path d="M-48 0h17l9-21 16 43 14-48 18 52 11-26h19"/><circle cx="-48" cy="0" r="4" fill="#ededf0"/><circle cx="48" cy="0" r="4" fill="#ededf0"/>',
    }
    return marks[family]


def frame_svg(family: str, frame: int) -> str:
    phase = frame / FRAME_COUNT
    glow_x = WIDTH / 2 + cos(phase * 2 * pi) * 420
    pulse = 0.55 + 0.25 * (1 + cos(phase * 2 * pi))
    label = FAMILY_LABELS[family]
    return f'''<svg xmlns="http://www.w3.org/2000/svg" width="{WIDTH}" height="{HEIGHT}" viewBox="0 0 {WIDTH} {HEIGHT}">
<defs>
  <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop stop-color="#09090b"/><stop offset="1" stop-color="#17171b"/></linearGradient>
  <linearGradient id="glow"><stop stop-color="#c6c6cc" stop-opacity="0"/><stop offset=".5" stop-color="#efeff2" stop-opacity=".62"/><stop offset="1" stop-color="#c6c6cc" stop-opacity="0"/></linearGradient>
  <pattern id="dots" width="20" height="20" patternUnits="userSpaceOnUse"><circle cx="1" cy="1" r=".65" fill="#929299" opacity=".18"/></pattern>
  <clipPath id="round"><rect x="1" y="1" width="1022" height="190" rx="22"/></clipPath>
</defs>
<g clip-path="url(#round)">
  <rect width="1024" height="192" fill="url(#bg)"/><rect width="1024" height="192" fill="url(#dots)"/>
  <path d="M0 164H1024" stroke="#77777e" stroke-opacity=".12"/>
  <path d="M0 166H1024" stroke="#bfc0c6" stroke-opacity=".42" stroke-width="2"/>
  <rect x="{glow_x - 76:.1f}" y="163" width="152" height="6" fill="url(#glow)"/>
  <circle cx="110" cy="86" r="57" fill="none" stroke="#9a9aa1" stroke-opacity=".13"/>
  <circle cx="110" cy="86" r="48" fill="none" stroke="#d5d5da" stroke-opacity="{pulse:.2f}" stroke-width="1.5"/>
  <g transform="translate(110 86)" fill="none" stroke="#e1e1e5" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round">{icon(family)}</g>
  <text x="204" y="89" fill="#f0f0f2" font-family="DejaVu Sans,Arial,sans-serif" font-size="29" font-weight="600" letter-spacing="3">{label}</text>
  <text x="206" y="119" fill="#a8a8af" font-family="DejaVu Sans,Arial,sans-serif" font-size="14" letter-spacing="2">DISCORD · MODULES</text>
  <path d="M204 139h112" stroke="#d3d3d8" stroke-opacity=".62"/>
  <circle cx="978" cy="35" r="2" fill="#e2e2e5" opacity=".7"/>
  <circle cx="997" cy="35" r="2" fill="#a4a4ab" opacity=".5"/>
  <circle cx="1016" cy="35" r="2" fill="#66666d" opacity=".4"/>
</g>
<rect x="1" y="1" width="1022" height="190" rx="22" fill="none" stroke="#77777e" stroke-opacity=".4"/>
</svg>'''


def encode_family(ffmpeg: str, family: str, directory: Path) -> Path:
    for frame in range(FRAME_COUNT):
        (directory / f"frame-{frame:02d}.svg").write_text(frame_svg(family, frame), encoding="utf-8")
    output = directory / f"{family}.gif"
    subprocess.run(
        [
            ffmpeg,
            "-hide_banner",
            "-loglevel",
            "error",
            "-framerate",
            str(FRAME_RATE),
            "-i",
            str(directory / "frame-%02d.svg"),
            "-filter_complex",
            f"[0:v]scale={OUTPUT_WIDTH}:{OUTPUT_HEIGHT}:flags=area,format=gray,split[a][b];"
            "[a]palettegen=max_colors=16:stats_mode=diff[p];"
            "[b][p]paletteuse=dither=none:diff_mode=rectangle",
            "-gifflags",
            "+transdiff",
            "-loop",
            "0",
            "-y",
            str(output),
        ],
        check=True,
    )
    return output


def main() -> int:
    ffmpeg = shutil.which("ffmpeg")
    if not ffmpeg:
        print("ERREUR : ffmpeg avec prise en charge GIF est requis.", file=sys.stderr)
        return 2
    OUTPUT.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(prefix="fwu-banners-") as temporary:
        temp = Path(temporary)
        families = sorted(set(CATEGORY_FAMILY.values()))
        encoded = {}
        for family in families:
            directory = temp / family
            directory.mkdir()
            encoded[family] = encode_family(ffmpeg, family, directory)
        for category, family in sorted(CATEGORY_FAMILY.items()):
            destination = OUTPUT / f"{category}.gif"
            shutil.copyfile(encoded[family], destination)
            print(f"{destination.relative_to(ROOT)} ({destination.stat().st_size} octets)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
