"""Le givre de la vitre, pour l'attente. Entrée : la cristallisation simulée (pousse.py). Sortie : public/attente/givre.webp.

L'image ne contient que l'essentiel, en gris : la distance au bord des cristaux, puis la direction de leur pousse (cosinus
et sinus de l'angle double, côte à côte). Les nervures sont tracées par la puce du visiteur, dans src/attente/glace.ts.
"""
import os
import sys

import numpy as np
from PIL import Image
from scipy import ndimage as N

W, SEEN, REACH = 1600, 1000, 24.0
OUT = os.path.join(os.path.dirname(__file__), '../../public/attente/givre.webp')
d = np.load(sys.argv[1])
edge = 6
p = d['p'].astype(np.float32)[edge:-edge, edge:-edge]
f = d['frz'].astype(np.float32)[edge:-edge, edge:-edge]
f = np.where(f > 0, f / f.max(), 1.0)
z = W / p.shape[1]
p = np.clip(N.zoom(p, z, order=3), 0, 1)
f = np.clip(N.zoom(f, z, order=1), 0, 1)
H, W = p.shape


def soft(size, seed):
    q = 8
    a = np.random.default_rng(seed).normal(size=(H // q + 2, W // q + 2)).astype(np.float32)
    a = N.gaussian_filter(a, size / q, mode='reflect')
    return N.zoom(a / a.std(), q, order=1)[:H, :W]


# Une vraie vitre n'est jamais régulière : les tiges se courbent un peu.
yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
bend = [yy + soft(150, 1) * 26 + soft(40, 3) * 4, xx + soft(150, 2) * 26 + soft(40, 4) * 4]
p = N.map_coordinates(p, bend, order=1, mode='reflect')
f = N.map_coordinates(f, bend, order=1, mode='reflect')
ice = p > 0.5
far = N.distance_transform_edt(ice) - N.distance_transform_edt(~ice)
gy, gx = np.gradient(N.gaussian_filter(f, 2.2))
n = np.hypot(gx, gy) + 1e-9
c, s = (N.gaussian_filter(v, 2.5) for v in ((gx * gx - gy * gy) / n**2, 2 * gx * gy / n**2))
n = np.hypot(c, s) + 1e-6
hh = round(H * SEEN / W / 2) * 2
grey = lambda a, w, h: np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255 + 0.5).astype(np.uint8)).resize((w, h), Image.LANCZOS))
sheet = np.vstack([grey(0.5 + N.gaussian_filter(far, 0.7) / REACH / 2, SEEN, hh), np.hstack([grey(0.5 + 0.5 * v / n, SEEN // 2, hh // 2) for v in (c, s)])])
Image.fromarray(sheet).convert('RGB').save(OUT, quality=int(sys.argv[2]) if len(sys.argv) > 2 else 62, method=6)
print(sheet.shape[::-1], os.path.getsize(OUT) // 1024, 'Ko')
