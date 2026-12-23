"""Cristallisation du givre sur une vitre, depuis ses bords (modèle de champ de phase de Kobayashi).

python pousse.py 1600 1120 4600 11 givre.npz : largeur, hauteur, pas, graine, sortie.
La sortie contient p, la part de glace en chaque point, et frz, le pas où il a gelé. Compter environ huit minutes.
"""
import sys

import numba as nb
import numpy as np
from numba import njit, prange
from scipy.spatial import cKDTree

nb.set_num_threads(4)
W, H, STEPS, SEED = (int(v) for v in sys.argv[1:5])
OUT = sys.argv[5]
rng = np.random.default_rng(SEED)
DT, DX, NOISE, HEAT = (np.float32(v) for v in (1.6e-4, .03, .05, 1.75))


@njit(parallel=True, fastmath=True)
def step(p, T, p2, T2, tilt, ax, ay, e2, dt, dx, noise, frz, n, heat):
    H, W = p.shape
    tau, eb, delta, al, ga = 3e-4, .01, .036, .9, 10.
    # Six branches : la glace pousse plus vite dans les six directions du cristal.
    for y in prange(1, H - 1):
        for x in range(1, W - 1):
            gx, gy = (p[y, x + 1] - p[y, x - 1]) / (2 * dx), (p[y + 1, x] - p[y - 1, x]) / (2 * dx)
            if gx * gx + gy * gy < 1e-12:
                ax[y, x], ay[y, x], e2[y, x] = 0, 0, eb * eb
                continue
            a = 6 * (np.arctan2(gy, gx) - tilt[y, x])
            e, d = eb * (1 + delta * np.cos(a)), -eb * 6 * delta * np.sin(a)
            ax[y, x], ay[y, x], e2[y, x] = e * d * gy, e * d * gx, e * e
    for y in prange(2, H - 2):
        s = np.uint32((y * 7919 + n * 104729) & 0xffffffff)
        for x in range(2, W - 2):
            q = p[y, x]
            lt = (2 * (T[y, x + 1] + T[y, x - 1] + T[y + 1, x] + T[y - 1, x]) + T[y + 1, x + 1] + T[y + 1, x - 1] + T[y - 1, x + 1] + T[y - 1, x - 1] - 12 * T[y, x]) / (3 * dx * dx)
            lp = (2 * (p[y, x + 1] + p[y, x - 1] + p[y + 1, x] + p[y - 1, x]) + p[y + 1, x + 1] + p[y + 1, x - 1] + p[y - 1, x + 1] + p[y - 1, x - 1] - 12 * q) / (3 * dx * dx)
            gx, gy = (p[y, x + 1] - p[y, x - 1]) / (2 * dx), (p[y + 1, x] - p[y - 1, x]) / (2 * dx)
            turn = (ay[y + 1, x] - ay[y - 1, x] - ax[y, x + 1] + ax[y, x - 1]) / (2 * dx)
            pull = e2[y, x] * lp + ((e2[y, x + 1] - e2[y, x - 1]) * gx + (e2[y + 1, x] - e2[y - 1, x]) * gy) / (2 * dx)
            m = al / np.pi * np.arctan(ga * (1 - T[y, x]))
            s = np.uint32((s * np.uint32(1664525) + np.uint32(1013904223)) & 0xffffffff)
            dp = dt / tau * (turn + pull + q * (1 - q) * (q - .5 + m + noise * (s / 4294967296. - .5)))
            p2[y, x] = q + dp
            T2[y, x] = T[y, x] + dt * lt + heat * dp
            if q + dp > .5 and frz[y, x] == 0:
                frz[y, x] = n


# Les germes se serrent au bord.
seeds = []
around = 2 * (W + H)
for _ in range(int(around / 38)):
    u, g = rng.random() * around, abs(rng.normal()) * 8 + 4
    seeds.append((u, H - g) if u < W else (u - W, g) if u < 2 * W else (g, u - 2 * W) if u < 2 * W + H else (W - g, u - 2 * W - H))
# Rayures invisibles de la vitre : le givre s'y accroche et pousse de part et d'autre.
for _ in range(9):
    x, y = rng.random() * W, rng.random() * H
    d, c = rng.random() * 6.28, (rng.random() - .5) * .02
    for _ in range(int(rng.integers(8, 20))):
        seeds.append((x, y))
        r = rng.random() * 26 + 10
        x, y, d = x + np.cos(d) * r, y + np.sin(d) * r, d + c * r
        if not (0 < x < W and 0 < y < H):
            break
seeds = np.array(seeds)
seeds[:, 0] = seeds[:, 0].clip(5, W - 6)
seeds[:, 1] = seeds[:, 1].clip(5, H - 6)

yy, xx = np.mgrid[0:H, 0:W].astype(np.float32)
near = cKDTree(seeds).query(np.c_[xx.ravel(), yy.ravel()], workers=4)[1].reshape(H, W)
tilt = (rng.random(len(seeds)) * np.pi / 3)[near].astype(np.float32)
p = np.zeros((H, W), np.float32)
T = np.zeros_like(p)
for x, y in seeds:
    p[(xx - x) ** 2 + (yy - y) ** 2 < 9] = 1
p2, T2, ax, ay, e2 = p.copy(), T.copy(), np.zeros_like(p), np.zeros_like(p), np.full_like(p, 1e-4)
frz = (p > .5).astype(np.int32)
for n in range(1, STEPS + 1):
    step(p, T, p2, T2, tilt, ax, ay, e2, DT, DX, NOISE, frz, n, HEAT)
    p, p2, T, T2 = p2, p, T2, T
print('gelé :', round((p > .5).mean() * 100), '%')
np.savez_compressed(OUT, p=p.astype(np.float16), frz=frz)
