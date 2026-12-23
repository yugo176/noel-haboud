"""Convertit les deux premières images de la page (app.poster() en développement) en WebP léger."""
from pathlib import Path
from PIL import Image

here = Path(__file__).resolve().parent.parent
for name in ("affiche-large", "affiche-haute"):
    Image.open(here / ".tmp/shots" / f"{name}.jpg").save(here / "public" / f"{name}.webp", quality=78, method=6)
