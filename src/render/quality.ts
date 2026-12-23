/** Un niveau de qualité, compté en pixels : une petite fenêtre reste donc nette même sur une machine modeste. */
export interface Quality {
  /** Image affichée. */
  pixels: number;
  /** Image dessinée pendant un mouvement, puis mémoire qui la lisse. */
  inner: number;
  outer: number;
  /** Part des aiguilles dessinées pendant un mouvement. */
  detail: number;
  /** À l'arrêt, une passe étalée sur trois images : l'animation reste fluide pendant que l'image s'affine. */
  slices: boolean;
  /** Durée d'une image de rotation, comparée au niveau PROBE. */
  cost: number;
}

export const LEVELS: Quality[] = [
  { pixels: 0.7e6, inner: 0.16e6, outer: 0.27e6, detail: 0.4, slices: true, cost: 0.68 },
  { pixels: 1.0e6, inner: 0.3e6, outer: 0.52e6, detail: 0.5, slices: true, cost: 0.85 },
  { pixels: 1.4e6, inner: 0.54e6, outer: 0.9e6, detail: 0.6, slices: true, cost: 1 },
  { pixels: 2.2e6, inner: 1.34e6, outer: 1.86e6, detail: 0.85, slices: true, cost: 2 },
  { pixels: 3.6e6, inner: 3.6e6, outer: 3.6e6, detail: 1, slices: false, cost: 4 },
];
export const PROBE = 2;

/** Choisit un niveau d'après le temps réel d'une image de rotation, en millisecondes, mesuré à un niveau donné. */
export function levelFor(ms: number, at = PROBE): number {
  const probe = ms / LEVELS[at]!.cost;
  return probe < 4 ? 4 : probe < 8 ? 3 : probe < 14.5 ? 2 : probe < 22 ? 1 : 0;
}

/** Part de chaque côté de l'image qu'un budget de pixels permet de garder. */
export const partFor = (budget: number, pixels: number): number => Math.min(1, Math.sqrt(budget / pixels));

/** Densité de pixels de l'écran, sans dépasser le budget du niveau. */
export const densityFor = (q: Quality, w: number, h: number, device: number): number => Math.min(device, Math.max(0.6, Math.sqrt(q.pixels / (w * h))));

/** Surveille la cadence pendant les mouvements et signale quand il faut baisser d'un cran. */
export class Watch {
  private slow = 0;
  private seen = 0;

  /** Renvoie vrai si trop d'images récentes ont été en retard. */
  tick(ms: number, moving: boolean): boolean {
    if (!moving || ms > 250) return false;
    this.seen++;
    if (ms > 23) this.slow++;
    if (this.seen < 50) return false;
    const bad = this.slow > 18;
    this.seen = this.slow = 0;
    return bad;
  }
}
