import { PALETTES } from './tree/palettes.ts';

/** Une boule accrochée par le visiteur : sa place, puis sa sorte dans la palette. */
export type Hung = [place: number, kind: number];

/** Un sapin qu'on offre : ses couleurs, ses boules, et le prénom de qui l'a décoré. */
export interface Gift {
  palette: number;
  balls: Hung[];
  from: string;
}

const VERSION = 1;
export const NAME = 24; // longueur d'un prénom

/** Un prénom, rien d'autre : ni adresse, ni phrase, ni symbole. */
export const firstName = (text: string) => [...text.normalize('NFC').replace(/[^\p{L}\p{M}'’ -]/gu, '').replace(/\s+/g, ' ').trimStart()].slice(0, NAME).join('');

/** Le sapin tient dans l'adresse de la page, après le #, que le navigateur n'envoie à aucun serveur. Deux signes par boule, à peu près. */
export function linkTo({ palette, balls, from }: Gift, page = location.href): string {
  const bits: number[] = [];
  const put = (value: number, size: number) => {
    for (let i = size - 1; i >= 0; i--) bits.push((value >> i) & 1);
  };
  put(VERSION, 4);
  put(palette, 3);
  put(balls.length, 8);
  for (const [place, kind] of balls) {
    put(place, 8);
    put(kind, 3);
  }
  while (bits.length % 8) bits.push(0);
  const bytes = Array.from({ length: bits.length / 8 }, (_, i) => bits.slice(i * 8, i * 8 + 8).reduce((n, b) => n * 2 + b, 0));
  const code = btoa(String.fromCharCode(...bytes)).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
  const url = new URL(page);
  url.search = '';
  const name = firstName(from).trim();
  url.hash = `sapin=${code}${name ? `&de=${encodeURIComponent(name)}` : ''}`;
  return url.href;
}

/** Relit un sapin offert. Une adresse abîmée donne le sapin de tout le monde, jamais une erreur. */
export function giftIn(hash = location.hash): Gift | null {
  try {
    const parts = new URLSearchParams(hash.slice(1));
    const code = parts.get('sapin');
    if (!code) return null;
    const bytes = [...atob(code.replace(/-/g, '+').replace(/_/g, '/'))].map((c) => c.charCodeAt(0));
    let at = 0;
    const take = (size: number) => {
      let n = 0;
      for (let i = 0; i < size; i++, at++) {
        const byte = bytes[at >> 3];
        if (byte === undefined) throw new RangeError('adresse trop courte');
        n = n * 2 + ((byte >> (7 - (at & 7))) & 1);
      }
      return n;
    };
    if (take(4) !== VERSION) return null;
    const palette = take(3);
    const kinds = PALETTES[palette]?.balls.length;
    if (!kinds) return null;
    const balls = Array.from({ length: take(8) }, (): Hung => [take(8), take(3) % kinds]);
    return { palette, balls, from: firstName(parts.get('de') ?? '').trim() };
  } catch {
    return null;
  }
}
