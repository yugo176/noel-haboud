"""« Noël », écrit au doigt dans le givre. Sortie : public/attente/mot.webp.

Deux gris côte à côte : la distance au trait, puis l'instant où le doigt y passe. Les coulures viennent après le mot.
"""
import os

import numpy as np
from numba import njit, prange
from PIL import Image

OUT = os.path.join(os.path.dirname(__file__), '../../public/attente/mot.webp')
N = [(-.12, .02), (-.02, .7), (.10, 1.45), (.20, 2.06), (.27, 2.10), (.40, 1.72), (.70, 1.02), (1.02, .34), (1.17, .06), (1.23, .10), (1.30, .75), (1.40, 1.5), (1.52, 2.16)]
O = [(2.42, 1.02), (2.14, 1.00), (1.90, .74), (1.86, .36), (2.06, .05), (2.40, .03), (2.68, .30), (2.72, .70), (2.52, .99), (2.36, .98), (2.46, .80), (2.78, .68), (3.06, .66)]
EL = [(3.06, .66), (3.10, .50), (3.36, .50), (3.66, .66), (3.76, .90), (3.62, 1.07), (3.38, 1.00), (3.20, .68), (3.20, .30), (3.42, .04), (3.74, .04), (4.02, .26), (4.24, .62), (4.52, 1.24), (4.70, 1.86), (4.68, 2.24), (4.50, 2.28), (4.36, 1.90), (4.32, 1.20), (4.34, .50), (4.46, .12), (4.70, .02), (4.98, .18), (5.20, .44)]
DOTS = [(3.24, 1.52), (3.30, 1.44)], [(3.66, 1.58), (3.71, 1.50)]
DROPS = (1.20, -.02, .40), (3.60, -.02, .62), (4.73, -.02, .26)
X0, X1, Y0, Y1 = -.75, 6.05, -1.35, 2.75
SLANT = .10


def curve(points, n=14):
    """Courbe de Catmull-Rom : elle passe par tous les points, sans boucle parasite."""
    P = np.array(points, float)
    Q = np.vstack([2 * P[0] - P[1], P, 2 * P[-1] - P[-2]])
    out = []
    for i in range(1, len(Q) - 2):
        a, b, c, d = Q[i - 1:i + 3]
        T = [0.0]
        for u, v in ((a, b), (b, c), (c, d)):
            T.append(T[-1] + max(1e-3, np.hypot(*(v - u))) ** .5)
        for t in np.linspace(T[1], T[2], n, endpoint=False):
            mix = lambda p, q, x, y: (y - t) / (y - x) * p + (t - x) / (y - x) * q
            A1, A2, A3 = mix(a, b, T[0], T[1]), mix(b, c, T[1], T[2]), mix(c, d, T[2], T[3])
            out.append(mix(mix(A1, A2, T[0], T[2]), mix(A2, A3, T[1], T[3]), T[1], T[2]))
    return np.array(out + [P[-1]])


segments, t = [], 0.0
for points, wide in ((N, .115), (O, .115), (EL, .115), (DOTS[0], .10), (DOTS[1], .10)):
    P = curve(points)
    P += np.random.default_rng(len(P)).normal(size=P.shape) * .0025
    P[:, 0] += P[:, 1] * SLANT
    for a, b in zip(P[:-1], P[1:]):
        k = max(.02, np.hypot(*(b - a)))
        segments.append((*a, *b, t, t + k, wide, wide))
        t += k
    t += .35  # le doigt se lève
word = t - .35
for x, y, k in DROPS:
    n = 18
    px = x + y * SLANT + np.cumsum(np.random.default_rng(int(x * 100)).normal(size=n + 1)) * .004
    wide = lambda s: .030 + .022 * max(0, (s - .80) / .2)
    for i in range(n):
        a, b = i / n, (i + 1) / n
        segments.append((px[i], y - k * a, px[i + 1], y - k * b, word + .2 + 3.2 * a ** 1.4, word + .2 + 3.2 * b ** 1.4, wide(a), wide(b)))
S = np.array(segments, np.float32)
total = word + 3.6
W = 1088
H = round(W * (Y1 - Y0) / (X1 - X0))


@njit(parallel=True, fastmath=True)
def chart(S, W, H):
    o = np.zeros((H, W, 2), np.float32)
    for j in prange(H):
        y = Y1 - (j + .5) / H * (Y1 - Y0)
        for i in range(W):
            x = X0 + (i + .5) / W * (X1 - X0)
            best, when, first = 9., 0., 1e9
            for s in S:
                dx, dy = s[2] - s[0], s[3] - s[1]
                q = min(1., max(0., ((x - s[0]) * dx + (y - s[1]) * dy) / (dx * dx + dy * dy + 1e-9)))
                d = np.sqrt((x - s[0] - q * dx) ** 2 + (y - s[1] - q * dy) ** 2) - (s[6] + (s[7] - s[6]) * q)
                t = s[4] + (s[5] - s[4]) * q
                if d < best:
                    best, when = d, t
                if d < .03 and t < first:
                    first = t
            o[j, i, 0] = best
            o[j, i, 1] = first if first < 1e8 else when
    return o


m = chart(S, W, H)
small = lambda a: np.asarray(Image.fromarray((np.clip(a, 0, 1) * 255 + .5).astype(np.uint8)).resize((W // 2, H // 2), Image.BOX))
sheet = np.hstack([small(.5 - m[..., 0] / .5), small(m[..., 1] / total)])
Image.fromarray(sheet).convert('RGB').save(OUT, quality=80, method=6)
print(sheet.shape[::-1], 'écrit à', round(word / total, 3), os.path.getsize(OUT) // 1024, 'Ko')
