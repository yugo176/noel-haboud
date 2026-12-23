/** Ce que la page dit à la vitre, qui se dessine dans son propre fil. */
export type Order =
  | { canvas: OffscreenCanvas; images: Pictures; tall: boolean; brief: boolean; size: [number, number] }
  | { size: [number, number] }
  /** Avancement du chargement, de 0 à 1. */
  | { part: number }
  /** Vrai pendant qu'on mesure la puce : la vitre garde son image. */
  | { hold: boolean }
  /** Tout est prêt : elle peut fondre dès que le mot est écrit. */
  | { ready: true };

/** Et ce qu'elle répond. */
export type News = 'gelee' | 'ecrite' | 'fond' | 'fondue' | 'panne';

/** Le givre et le mot, puis le lac : net, à demi flou, très flou, et sa seule lueur. */
export type Picture = 'givre' | 'mot' | 'net' | 'demi' | 'flou' | 'halo';
export type Pictures = Record<Picture, Blob | ImageBitmap>;
