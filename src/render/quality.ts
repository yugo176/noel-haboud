/** Un niveau de qualité : pixels dessinés à l'arrêt, et part gardée pendant un mouvement. */
export interface Quality {
  pixels: number;
  inner: number;
  outer: number;
  /** Part des aiguilles dessinées pendant un mouvement. */
  detail: number;
  /** À l'arrêt, une passe étalée sur trois images : l'animation reste fluide pendant que l'image s'affine. */
  slices: boolean;
}

export const LEVELS: Quality[] = [
  { pixels: 0.7e6, inner: 0.48, outer: 0.62, detail: 0.4, slices: true },
  { pixels: 1.0e6, inner: 0.55, outer: 0.72, detail: 0.5, slices: true },
  { pixels: 1.4e6, inner: 0.62, outer: 0.8, detail: 0.6, slices: true },
  { pixels: 2.2e6, inner: 0.78, outer: 0.92, detail: 0.85, slices: true },
  { pixels: 3.6e6, inner: 1, outer: 1, detail: 1, slices: false },
];
export const PROBE = 2;

/** Choisit un niveau d'après le temps réel d'une image de rotation au niveau PROBE, en millisecondes. */
export const levelFor = (ms: number): number => (ms < 4 ? 4 : ms < 8 ? 3 : ms < 14.5 ? 2 : ms < 22 ? 1 : 0);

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
