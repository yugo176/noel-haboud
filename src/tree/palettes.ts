/** Une façon d'habiller le sapin : la couleur de ses ampoules et de ses boules. */
export interface Palette {
  name: string;
  /** Lumière des ampoules, comparée au blanc chaud d'origine. */
  light: [number, number, number];
  /** Ampoules de toutes les couleurs, au lieu d'une seule. */
  mixed?: boolean;
  /** Teinte (lumière linéaire), puis finition : 0 miroir, 1 satin, 2 pailletée. */
  balls: { color: [number, number, number]; finish: number; share: number }[];
  /** Les mêmes teintes pour la page : la boule principale, puis la seconde. */
  css: [string, string];
}

export const PALETTES: Palette[] = [
  {
    name: 'Rouge et or',
    light: [1, 1, 1],
    balls: [
      { color: [0.62, 0.01, 0.018], finish: 0, share: 0.34 },
      { color: [0.44, 0.006, 0.014], finish: 1, share: 0.22 },
      { color: [1.0, 0.63, 0.18], finish: 0, share: 0.22 },
      { color: [0.92, 0.55, 0.14], finish: 2, share: 0.22 },
    ],
    css: ['#c2161f', '#e9b04b'],
  },
  {
    name: 'Argent et glace',
    light: [0.8, 1.35, 3.1],
    balls: [
      { color: [0.8, 0.86, 0.95], finish: 0, share: 0.3 },
      { color: [0.2, 0.44, 0.8], finish: 1, share: 0.22 },
      { color: [0.025, 0.08, 0.34], finish: 0, share: 0.22 },
      { color: [0.86, 0.92, 1.0], finish: 2, share: 0.26 },
    ],
    css: ['#dfe9f7', '#2f63b8'],
  },
  {
    name: 'Multicolore',
    light: [1, 1, 1],
    mixed: true,
    balls: [
      { color: [0.62, 0.01, 0.018], finish: 0, share: 0.22 },
      { color: [0.012, 0.3, 0.085], finish: 0, share: 0.2 },
      { color: [0.02, 0.085, 0.52], finish: 0, share: 0.2 },
      { color: [1.0, 0.63, 0.18], finish: 0, share: 0.2 },
      { color: [0.72, 0.05, 0.28], finish: 1, share: 0.18 },
    ],
    css: ['#12804a', '#c62a7a'],
  },
];
