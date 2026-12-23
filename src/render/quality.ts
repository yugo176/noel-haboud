/** Un niveau de qualité, compté en pixels : une petite fenêtre reste donc nette même sur une machine modeste. */
export interface Quality {
  /** Image affichée. */
  pixels: number;
  /** Image dessinée pendant un mouvement, puis mémoire qui la lisse. */
  inner: number;
  outer: number;
  /** Part des aiguilles dessinées pendant un mouvement : un des lots du fichier (0,35 ; 0,5 ; 0,7 ; 0,85), répartis dans tout l'arbre. */
  detail: number;
  /** À l'arrêt, une passe étalée sur trois images : l'animation reste fluide pendant que l'image s'affine. */
  slices: boolean;
  /** Durée d'une image de rotation, comparée au niveau PROBE. */
  cost: number;
  /** Densité la plus basse acceptée : sur un très grand écran, une machine modeste garde de la marge. */
  floor: number;
}

export const LEVELS: Quality[] = [
  { pixels: 0.7e6, inner: 0.16e6, outer: 0.27e6, detail: 0.35, slices: true, cost: 0.55, floor: 0.36 },
  { pixels: 1.0e6, inner: 0.3e6, outer: 0.52e6, detail: 0.5, slices: true, cost: 0.72, floor: 0.45 },
  { pixels: 1.4e6, inner: 0.54e6, outer: 0.9e6, detail: 0.7, slices: true, cost: 1, floor: 0.52 },
  { pixels: 2.2e6, inner: 1.34e6, outer: 1.86e6, detail: 0.85, slices: true, cost: 1.6, floor: 0.6 },
  { pixels: 3.6e6, inner: 3.6e6, outer: 3.6e6, detail: 1, slices: false, cost: 2.4, floor: 0.6 },
];
export const PROBE = 2;

/** Choisit un niveau d'après le temps réel d'une image de rotation, en millisecondes, mesuré à un niveau donné. */
export function levelFor(ms: number, at = PROBE): number {
  const probe = ms / LEVELS[at]!.cost;
  return probe < 4 ? 4 : probe < 7 ? 3 : probe < 13.5 ? 2 : probe < 19.5 ? 1 : 0;
}

/** Part de chaque côté de l'image qu'un budget de pixels permet de garder. */
export const partFor = (budget: number, pixels: number): number => Math.min(1, Math.sqrt(budget / pixels));

/** Densité de pixels de l'écran, sans dépasser le budget du niveau. */
export const densityFor = (q: Quality, w: number, h: number, device: number): number => Math.min(device, Math.max(q.floor, Math.sqrt(q.pixels / (w * h))));

/** Surveille la cadence pendant les mouvements et signale quand il faut baisser d'un cran. */
export class Watch {
  private slow = 0;
  private seen = 0;
  /** Rythme de l'écran, appris quand il n'y a presque rien à dessiner : un téléphone économe peut plafonner à 30 images par seconde. */
  private beat = 16.7;

  /** Rythme mesuré avant le premier mouvement. */
  start(ms: number) {
    this.beat = Math.max(8, Math.min(50, ms));
  }

  learn(ms: number) {
    if (ms < 60) this.beat += Math.sign(ms - this.beat) * 0.5;
  }

  /** Renvoie vrai si trop d'images récentes ont été en retard. */
  tick(ms: number, moving: boolean): boolean {
    if (!moving || ms > 250) return false;
    this.seen++;
    if (ms > Math.max(23, this.beat * 1.4)) this.slow++;
    if (this.seen < 50) return false;
    const bad = this.slow > 10;
    this.seen = this.slow = 0;
    return bad;
  }
}
