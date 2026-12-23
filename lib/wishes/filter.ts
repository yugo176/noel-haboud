// Le filtre des vœux : une fonction pure. Un texte et un prénom entrent, un verdict sort.
import { isContact, isLink } from './contacts.ts';
import { isRude } from './rude.ts';

export type Code = 'vide' | 'long' | 'lien' | 'contact' | 'mot' | 'bruit';
export type Verdict = { ok: true; text: string; name: string } | { ok: false; code: Code };

const TEXT_MIN = 3;
export const TEXT_MAX = 140;
export const NAME_MAX = 24;
const EMOJI_MAX = 4;

/** Nettoie, mesure, puis cherche ce qui n'a pas sa place sur un mur public. */
export function check(rawText: string, rawName = ''): Verdict {
  const text = clean(rawText);
  const name = clean(rawName);
  const code = problem(text, name);
  return code ? { ok: false, code } : { ok: true, text, name };
}

function problem(text: string, name: string): Code | null {
  const size = signs(text).length;
  if (size < TEXT_MIN) return 'vide';
  if (size > TEXT_MAX || signs(name).length > NAME_MAX) return 'long';
  // Les deux champs se lisent ensemble : on ne peut pas finir une insulte dans le prénom.
  // Le texte se relit seul : un prénom bien choisi ne peut pas non plus l'excuser.
  const all = `${text}\n${name}`;
  if (isContact(all)) return 'contact';
  if (isLink(all)) return 'lien';
  if (isRude(text) || isRude(all)) return 'mot';
  return isNoise(text, all) ? 'bruit' : null;
}

/** Retire l'invisible, limite les accents empilés et ramène tout sur une ligne. */
export function clean(raw: string): string {
  return (
    raw
      .normalize('NFC')
      .replace(/[^\S\ufeff]|[\u0085\u2800]/gu, ' ')
      // Contrôles, largeur nulle, sens d'écriture… sauf ce qui soude les émojis.
      .replace(/[^\P{C}\u200d]|[^\P{Default_Ignorable_Code_Point}\u200d\ufe0f]/gu, '')
      .replace(/(?<![\p{Extended_Pictographic}\p{Emoji_Modifier}\ufe0f])\u200d|\u200d(?!\p{Extended_Pictographic})/gu, '')
      .replace(/(?<!\p{Emoji})\ufe0f/gu, '')
      // Deux accents posés sur une lettre latine, quatre signes dans les écritures qui en ont besoin.
      .replace(/(\p{Script=Inherited}{2})\p{Script=Inherited}+/gu, '$1')
      .replace(/(\p{M}{4})\p{M}+/gu, '$1')
      .replace(/ +/g, ' ')
      .trim()
  );
}

const segmenter = new Intl.Segmenter('fr', { granularity: 'grapheme' });
/** Les signes tels qu'on les voit : « é » compte pour un, une famille en émoji aussi. */
const signs = (s: string) => Array.from(segmenter.segment(s), (g) => g.segment);

const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20e3/u;

const SCRIPTS = ['Latin', 'Greek', 'Cyrillic', 'Armenian', 'Cherokee', 'Canadian_Aboriginal'].map((s) => new RegExp(`\\p{Script=${s}}`, 'u'));
/** « CОИИДЯD » mélange deux alphabets dans un mot. « kΩ » passe, et le « i » latin que l'on tape souvent en ukrainien aussi. */
const isMixed = (s: string) =>
  (s.match(/[\p{L}\p{M}]{3,}/gu) ?? []).some((w) => SCRIPTS.filter((r) => r.test(w.replace(/i/gi, ''))).length > 1);

/** Trop d'émojis, aucune lettre, une touche restée coincée, un mot sans fin, des lettres faites de drapeaux. */
function isNoise(text: string, all: string): boolean {
  const seen = signs(all);
  return (
    seen.filter((s) => EMOJI.test(s)).length > EMOJI_MAX ||
    seen.some((s) => [...s].length > 10) || // émojis soudés à la chaîne
    !(/\p{L}|<3/u.test(text) || EMOJI.test(text)) ||
    /^(.)\1{12,}$/u.test(text) ||
    /\p{Script=Latin}{31}/u.test(all) ||
    /\p{Regional_Indicator}/u.test(all.replace(/\p{RGI_Emoji_Flag_Sequence}/gv, '')) ||
    isMixed(all)
  );
}
