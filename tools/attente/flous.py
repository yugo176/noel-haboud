"""Le lac vu à travers la vitre, de plus en plus net. Entrée : la première image de la page. Sortie : public/attente/."""
import os

import numpy as np
from PIL import Image
from scipy import ndimage as N
from scipy.signal import fftconvolve

PUBLIC = os.path.join(os.path.dirname(__file__), '../../public')


def lens(r):
    """Tache d'un objectif : un disque, un peu plus clair au bord."""
    k = int(r) + 1
    y, x = np.mgrid[-k:k + 1, -k:k + 1]
    q = np.hypot(x, y)
    k = np.clip(r + .5 - q, 0, 1) * (.72 + .5 * np.clip(q / r, 0, 1) ** 5)
    return k / k.sum()


def save(a, name, size, quality):
    path = os.path.join(PUBLIC, 'attente', name + '.webp')
    Image.fromarray((np.clip(a, 0, 1) ** (1 / 2.2) * 255 + .5).astype(np.uint8)).resize(size, Image.LANCZOS).save(path, quality=quality, method=6)
    print(name, size, round(os.path.getsize(path) / 1024, 1), 'Ko')


for name, w, wide in (('large', 1200, 1), ('haute', 800, 1.05)):
    i = Image.open(os.path.join(PUBLIC, f'affiche-{name}.webp')).convert('RGB')
    h = round(i.height * w / i.width)
    a = (np.asarray(i.resize((w, h), Image.LANCZOS)) / 255.) ** 2.2
    # Une ampoule est bien plus lumineuse que le blanc de l'écran : on lui rend son éclat, et sa chaleur.
    top = a.max(-1, keepdims=True)
    q = np.clip((top - .42) / .58, 0, 1) ** 2
    pale = np.clip((a.min(-1, keepdims=True) / (top + 1e-6) - .25) / .5, 0, 1)
    a = a * (1 + 15 * q * (np.array([1., .80, .52]) * (1 - pale) + np.array([1.05, .56, .20]) * pale))

    def blur(r):
        r *= h / 864 * wide
        p = int(r) + 3
        z = np.pad(a, ((p, p), (p, p), (0, 0)), mode='edge')
        return np.stack([fftconvolve(z[..., j], lens(r), mode='same') for j in range(3)], -1)[p:-p, p:-p]

    save(1 - np.exp(-blur(13) * np.array([1.30, 1., .86])), f'flou-{name}', (w * 3 // 4, h * 3 // 4), 74)
    save(blur(4.5), f'demi-{name}', (w, h), 66)
    save(np.stack([N.gaussian_filter(a[..., j], h / 11, mode='nearest') for j in range(3)], -1), f'halo-{name}', (w // 8, h // 8), 80)
