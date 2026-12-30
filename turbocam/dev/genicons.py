# Genera los iconos de TurboCAM (ventana, .exe, página del móvil) a partir del
# dibujo de frontend/logo.svg, rehecho aquí con Pillow a 4x y reducido.
#   python dev/genicons.py
import os
from PIL import Image, ImageDraw

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))

INK, LUZ = "#101216", "#eef0f3"

def draw(size, pad=True):
    S = size * 4
    k = S / 64.0
    img = Image.new("RGBA", (S, S), (0, 0, 0, 0))
    d = ImageDraw.Draw(img)
    if pad:
        d.rounded_rectangle([2 * k, 2 * k, S - 2 * k, S - 2 * k], radius=9.75 * k, fill="#414856")
        d.rounded_rectangle([3.5 * k, 3.5 * k, S - 3.5 * k, S - 3.5 * k], radius=8.25 * k, fill=INK)
    else:
        d.rectangle([0, 0, S, S], fill=INK)
    R = lambda x, y, w, h, r, f: d.rounded_rectangle([x * k, y * k, (x + w) * k, (y + h) * k], radius=r * k, fill=f)
    C = lambda cx, cy, r, f: d.ellipse([(cx - r) * k, (cy - r) * k, (cx + r) * k, (cy + r) * k], fill=f)
    R(21, 15.5, 13, 8, 3, LUZ)
    R(12, 20, 40, 29, 8, LUZ)
    C(32, 34.5, 10, INK)
    C(32, 34.5, 5.2, LUZ)
    C(30.2, 32.7, 1.6, INK)
    C(45.2, 26.3, 2.1, INK)
    return img.resize((size, size), Image.LANCZOS)

big = draw(1024)
big.save(os.path.join(ROOT, "build", "appicon.png"))
sizes = [16, 20, 24, 32, 40, 48, 64, 96, 128, 256]
draw(256).save(os.path.join(ROOT, "build", "windows", "icon.ico"), sizes=[(s, s) for s in sizes])
# Iconos de la app instalable del móvil: a sangre (el sistema les pone su forma).
draw(192, pad=False).save(os.path.join(ROOT, "web", "icon-192.png"), optimize=True)
draw(512, pad=False).save(os.path.join(ROOT, "web", "icon-512.png"), optimize=True)
print("iconos listos")
