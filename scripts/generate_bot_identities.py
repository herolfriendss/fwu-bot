"""Génère l'identité animée de chaque bot (avatar et bannière GIF).

Thème : le fond animé du serveur (brume, neige, chemin pavé, noir et blanc).
Chaque bot porte un logo simple au trait (blanc, contour noir, ombre douce) rendu depuis les icônes
Lucide (licence ISC, scripts/identity-logos/LICENCE-lucide.txt) ; la bannière ajoute son nom en petit.
Aucun nom de produit n'est écrit (règle de marque).
Usage : python3 scripts/generate_bot_identities.py <fond.gif> [dossier de sortie]
"""
import sys
from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter, ImageFont, ImageSequence

FONT_BOLD = "/usr/share/fonts/opentype/inter/Inter-ExtraBold.otf"
FONT_LIGHT = "/usr/share/fonts/opentype/inter/Inter-Medium.otf"
FONT_NAME = "/usr/share/fonts/opentype/inter/Inter-Bold.otf"
LOGOS = Path(__file__).resolve().parent / "identity-logos"
INK = 26  # gris presque noir, comme le logo du serveur

# profil -> (nom affiché, sous-titre de la bannière, décalage horizontal du cadrage 0..1)
BOTS = {
    "fwu": ("prime", "bot principal", 0.50),
    "guard": ("guard", "protection", 0.10),
    "fdpdlavoc": ("fdpdlavoc", "musique · vocaux", 0.80),
    "suckme": ("suck me", "sys+ · animations", 0.30),
    "fisc": ("le fisc", "économie · casino", 0.65),
    "investplus": ("invest +", "abonnements", 0.95),
    "social": ("social", "profils · réputation", 0.20),
    "event": ("event", "événements · giveaways", 0.70),
    "dispatch": ("dispatch", "tickets · candidatures", 0.40),
    "arcade": ("arcade", "jeux · tournois", 0.85),
    "authority": ("authority", "dérogations", 0.05),
}

GRAY_PALETTE = [v for i in range(256) for v in (i, i, i)]


# La bannière du serveur affiche une barre de recherche (lien d'invitation) pendant la boucle :
# cette zone est remplacée par la même zone prise sur les images où la barre est absente,
# avec un bord adouci, pour garder la brume et la neige sans aucun texte.
BAR_BOX = (145, 200, 835, 340)  # pour une source de 960 x 540
CLEAN_FRAMES = (0, 1) + tuple(range(114, 125))  # la barre apparaît dès l’image 2
FEATHER = 18


def patch_mask(size):
    x0, y0, x1, y1 = BAR_BOX
    mask = Image.new("L", size, 0)
    ImageDraw.Draw(mask).rectangle((x0 + FEATHER, y0 + FEATHER, x1 - FEATHER, y1 - FEATHER), fill=255)
    return mask.filter(ImageFilter.GaussianBlur(FEATHER / 2))


def frames_of(path, step=2):
    src = Image.open(path)
    raw = [(frame.convert("L"), frame.info.get("duration", 40)) for frame in ImageSequence.Iterator(src)]
    clean = [raw[i][0] for i in CLEAN_FRAMES if i < len(raw)]
    mask = patch_mask(raw[0][0].size) if raw[0][0].size == (960, 540) else None
    durations, frames = [], []
    for index, (frame, duration) in enumerate(raw):
        if index % step:
            continue
        if mask is not None and index not in CLEAN_FRAMES:
            frame = Image.composite(clean[index % len(clean)], frame, mask)
        frames.append(frame)
        durations.append(duration * step)
    return frames, durations


def crop(frame, width, height, offset):
    fw, fh = frame.size
    scale = max(width / fw, height / fh)
    resized = frame.resize((round(fw * scale) + 1, round(fh * scale) + 1), Image.LANCZOS)
    x = round((resized.width - width) * offset)
    y = (resized.height - height) // 2
    return resized.crop((x, y, x + width, y + height))


def fit_font(draw, text, path, max_width, start):
    size = start
    while size > 10:
        font = ImageFont.truetype(path, size)
        box = draw.textbbox((0, 0), text, font=font)
        if box[2] - box[0] <= max_width:
            return font, box
        size -= 2
    return font, draw.textbbox((0, 0), text, font=font)


def text_layer(size, text, sub=None, scale=0.78, start=180):
    """Calque texte (masque) + halo clair pour la lisibilité sur la brume."""
    w, h = size
    mask = Image.new("L", size, 0)
    draw = ImageDraw.Draw(mask)
    font, box = fit_font(draw, text, FONT_BOLD, int(w * scale), start)
    tw, th = box[2] - box[0], box[3] - box[1]
    total = th + (int(th * 0.55) if sub else 0)
    x = (w - tw) // 2 - box[0]
    y = (h - total) // 2 - box[1]
    draw.text((x, y), text, font=font, fill=255)
    if sub:
        sfont, sbox = fit_font(draw, sub.upper(), FONT_LIGHT, int(w * 0.6), max(12, int(th * 0.28)))
        spaced = " ".join(sub.upper())
        sfont, sbox = fit_font(draw, spaced, FONT_LIGHT, int(w * 0.7), max(12, int(th * 0.26)))
        draw.text(((w - (sbox[2] - sbox[0])) // 2 - sbox[0], y + box[3] + int(th * 0.32)), spaced, font=sfont, fill=200)
    halo = mask.filter(ImageFilter.GaussianBlur(max(6, w // 40))).point(lambda v: min(255, v * 2))
    return mask, halo


def compose(frames, size, offset, text, sub=None, scale=0.78, start=180):
    mask, halo = text_layer(size, text, sub, scale, start)
    ink = Image.new("L", size, INK)
    white = Image.new("L", size, 245)
    out = []
    n = len(frames)
    for i, frame in enumerate(frames):
        # Chaque bot démarre la boucle à un moment différent pour ne pas avoir des avatars identiques.
        base = crop(frames[(i + int(offset * n)) % n], *size, offset)
        base = Image.composite(white, base, halo.point(lambda v: v * 0.55))
        base = Image.composite(ink, base, mask)
        out.append(to_gray_p(base))
    return out


def logo_layer(profile, size, logo_px, top, name=None):
    """Logo (gris + alpha) centré, et nom espacé en petit dessous (bannière)."""
    w, h = size
    logo = Image.open(LOGOS / f"{profile}.png").convert("LA").resize((logo_px, logo_px), Image.LANCZOS)
    gray = Image.new("L", size, 0)
    alpha = Image.new("L", size, 0)
    x = (w - logo_px) // 2
    gray.paste(logo.getchannel("L"), (x, top))
    alpha.paste(logo.getchannel("A"), (x, top))
    if name:
        spaced = " ".join(name.upper())
        draw_g = ImageDraw.Draw(gray)
        font, box = fit_font(draw_g, spaced, FONT_NAME, int(w * 0.6), 22)
        tx = (w - (box[2] - box[0])) // 2 - box[0]
        ty = top + int(logo_px * 0.86)
        shadow = Image.new("L", size, 0)
        ImageDraw.Draw(shadow).text((tx, ty + 1), spaced, font=font, fill=255, stroke_width=3)
        shadow = shadow.filter(ImageFilter.GaussianBlur(2))
        gray = Image.composite(Image.new("L", size, 17), gray, shadow.point(lambda v: 255 if v else 0))
        alpha = Image.composite(shadow.point(lambda v: int(v * 0.8)), alpha, shadow.point(lambda v: 255 if v else 0))
        ImageDraw.Draw(gray).text((tx, ty), spaced, font=font, fill=17, stroke_width=2, stroke_fill=17)
        ImageDraw.Draw(alpha).text((tx, ty), spaced, font=font, fill=235, stroke_width=2, stroke_fill=235)
        ImageDraw.Draw(gray).text((tx, ty), spaced, font=font, fill=255)
        ImageDraw.Draw(alpha).text((tx, ty), spaced, font=font, fill=255)
    return gray, alpha


def compose_logo(frames, size, offset, profile, logo_px, top, name=None):
    gray, alpha = logo_layer(profile, size, logo_px, top, name)
    out = []
    n = len(frames)
    for i in range(n):
        base = crop(frames[(i + int(offset * n)) % n], *size, offset)
        out.append(to_gray_p(Image.composite(gray, base, alpha)))
    return out


def to_gray_p(img):
    q = img.point(lambda v: (v // 4) * 4)
    p = Image.new("P", img.size)
    p.putpalette(GRAY_PALETTE)
    p.paste(q)
    return p


def save(frames, durations, path):
    frames[0].save(path, save_all=True, append_images=frames[1:], duration=durations, loop=0, optimize=True, disposal=1)


def main():
    source = sys.argv[1]
    outdir = Path(sys.argv[2] if len(sys.argv) > 2 else "public/identity")
    outdir.mkdir(parents=True, exist_ok=True)
    frames, durations = frames_of(source)
    for profile, (name, sub, offset) in BOTS.items():
        save(compose_logo(frames, (320, 320), offset, profile, 236, 42), durations, outdir / f"{profile}-avatar.gif")
        save(compose_logo(frames, (680, 240), offset, profile, 160, 18, name), durations, outdir / f"{profile}-banner.gif")
        print(profile, "ok")


if __name__ == "__main__":
    main()
