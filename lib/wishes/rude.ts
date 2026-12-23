// Les mots qui blessent, même déguisés. Le texte est relu de plusieurs façons, puis comparé au lexique.
import { fold } from './letters.ts';
import { DISTRESS, INNOCENT, PEOPLE, PEOPLE_EN, PHRASES, ROOTS, WORDS } from './words.ts';

const LEET: Record<string, string> = { 0: 'o', 3: 'e', 4: 'a', 5: 's', 7: 't', 8: 'b', 9: 'g', '@': 'a', $: 's', '€': 'e', '+': 't' };
/** c0nn4rd → connard. Le 1, le ! et le | valent « i » ou « l » ; à deux signes (7g, 5h), on ne touche à rien. */
const unleet = (s: string, one: string) =>
  s.replace(/[\p{L}\d@$€!|+]{3,}/gu, (w) =>
    /\p{L}/u.test(w) ? w.replace(/[01345789@$€]|(?<=[\p{L}\d])[!|+](?=[\p{L}\d])/gu, (c) => LEET[c] ?? one) : w,
  );

/** « c o n » ou « c.o.n » : trois signes isolés et plus se recollent, puis se séparent du premier mot. */
const glue = (s: string) =>
  s.replace(/(?<![\p{L}\d])[\p{L}\d@$](?:[^\p{L}\d@$]{1,3}[\p{L}\d@$](?![\p{L}\d])){2,}/gu, (run) => {
    const word = run.replace(/[^\p{L}\d@$]/gu, '');
    return /\p{L}/u.test(word) ? `${word} ${word.replace(/^(?:[aoy]+|(sale|gros(?:se)?|tes|bandede|especede))/, '$1 ')}` : run;
  });

/** « p-ute », « con.nard » : la ponctuation au milieu d'un mot disparaît. « T.G. » reste des initiales. */
const shut = (s: string) => s.replace(/(?<=\p{L}{2})[^\p{L}\d\s]{1,3}(?=\p{L})|(?<=\p{L})[^\p{L}\d\s]{1,3}(?=\p{L}{2})/gu, '');

const flatten = (raw: string) =>
  glue(
    fold(
      raw
        // « *Anna* » est écrit en gras, pas masqué.
        .replace(/(?<!\p{L})\*(\p{L}+)\*(?!\p{L})/gu, '$1')
        // « Salé », « crevé », « député » et « Garcés » ne sont pas des injures sans leur accent ; la Baïse est une rivière.
        .replace(/(?<!\p{L})(?:(?:sal|crev|déput|garc)[éè](?:e|s|es)?|baïse)(?!\p{L})/giu, ' 0 ')
        // « who're » est de l'anglais bien poli.
        .replace(/(?<=who)(?=['’]re)/gi, ' ')
        // « encuIé » : un grand i se glisse à la place d'un l.
        .replace(/(?<=\p{Ll})I(?=\p{Ll})/gu, 'l')
        // « P.Dos Santos » : une initiale, puis un nom.
        .replace(/(?<!\p{L})(\p{Lu}\.)(?=[^\P{Lu}AEIOUY]\p{Ll})/gu, '$1 ')
        // « la mer.De tout cœur » : la phrase finit au point, même sans espace.
        .replace(/(?<=\p{Ll})([.,;:!?]+)(?=\p{Lu}\p{Ll})/gu, '$1 ')
        // « à 5 h » n'est pas un mot en morceaux.
        .replace(/(?<=\d) (?=h(?!\p{L}))/giu, ''),
    ),
  );

/** « saluuuut » se lit « salut » ou « saluut » : une lettre étirée en vaut une ou deux. « coonne » reste tel quel. */
const STRETCHED = /([a-z])\1{2,}/;
const relax = (s: string, tries = 4): string[] => {
  if (!STRETCHED.test(s)) return [s];
  if (!tries) return relax(s.replace(new RegExp(STRETCHED, 'g'), '$1'));
  return ['$1', '$1$1'].flatMap((letters) => relax(s.replace(STRETCHED, letters), tries - 1));
};

/** « Con » veut dire « avec » en espagnol et en italien, « enfant » en vietnamien : ses voisins le trahissent. */
const INSULTED =
  '(?<!(?:^|[^a-z])(?:gro+s|sale|petit|ptit|pauvre|vieux|jeune|vrai|sacre|quel|un|le|les|ce|au|du|de|des|mon|ton|tes|vos|leur|air|pas|plus|tro+p|aussi|et|ou|mais' +
  '|salut|con|(?:t|t[^a-z]?es|tu es|est|etes|etre|suis|sommes|sont|etais|etait)(?: (?:si|tres|bien|tout|juste|assez|encore|toujours|[a-z]+ment))?)[^a-z]+)(?<![a-z])';
const WITH = new RegExp(
  `${INSULTED}con(?= [a-z])(?! (?:de|d|des|du|comme|qui|que (?:tu|t|vous)|et|ou|mais|pour|va|t|tu (?:es|as|m|n|t|vas|peux|veux|sais)|je|j|on|est|pas` +
    '|joyeux|noel|bonne|merci|salut|bisous?|ferme|ta|sa|ton|c|ca|ce|fini|con|ne|n?(?:ard|art|ar|asse)s?)(?![a-z]))',
  'g',
);
const CHILD = new RegExp(`${INSULTED}con(?![a-z])`, 'g');
const VIETNAMESE = /[\u1ea0-\u1ef9ơưđ]/i;

/** Les lectures possibles : des lettres, des chiffres et des espaces, rien d'autre. */
function views(raw: string): string[] {
  const flat = flatten(raw);
  const kind = VIETNAMESE.test(raw) ? CHILD : WITH;
  const all = [flat, unleet(flat, 'i'), unleet(flat, 'l')]
    .flatMap((s) => [s, shut(s)])
    .map((s) => s.replace(kind, '0').replace(/[^\p{L}\d]+/gu, ' ').trim());
  return [...new Set(all)].flatMap((s) => relax(s)).map((s) => s.replace(innocent, ' 0 '));
}

/** Une liste devient une expression qui ne lit que des mots entiers. */
const whole = (list: string[]) =>
  new RegExp(`(?<![^ \\d])(?:${fold(list.join('|')).replaceAll('~', '[^ \\d]*').replace(/[§£](?![a-z])/g, '$&[a-z]+')})(?![^ \\d])`, 'g');
const has = (view: string, list: RegExp) => view.search(list) >= 0;

const innocent = whole(INNOCENT);
const distress = whole(DISTRESS);
const words = whole(WORDS);
const phrases = whole(PHRASES);
const people = whole(PEOPLE);
const peopleEn = whole(PEOPLE_EN);

/** Les racines acceptent toute répétition et, dans leur version coupée, un petit écart entre les lettres. */
const spread = (gap: string) => ROOTS.join('|').replace(/[a-z]/g, (x) => `(?:(?:${x}${gap})+)`);
const root = new RegExp(spread(''));
const cutRoot = new RegExp(`(?<![^ \\d])(?:${spread('[ \\d]{0,2}')})[ersuz]{0,3}(?![^ \\d])`);
const hasRoot = (view: string) => root.test(view) || (root.test(view.replace(/[ \d]/g, '')) && cutRoot.test(view));

/** « p*te », « c***ard », « p.te » : chaque signe cache une lettre. Dans une racine, les lettres doubles comptent pour une. */
const single = (s: string) => s.replace(/([a-z])\1+/g, '$1');
const bare = (list: string[]) => list.map((w) => w.replace(/\(\?!.*/, '')).filter((w) => /^[a-z]+$/.test(w));
const plainRoots = bare(ROOTS).flatMap((w) => [w, `${w}s`, `${w}ing`, `${w}er`, `mother${w}er`]);
const plainWords = bare(WORDS);
const isMasked = (flat: string) =>
  // Après un point ou un tiret, « de », « du », « dos » annoncent plutôt un nom : « M.de Villiers ».
  (flat.match(/[a-z]+(?:[*#%_@][a-z*#%_@]*|[.°-](?!d[aeiou]s?(?![a-z]))[a-z]{2,})/g) ?? []).some((w) => {
    const guess = (s: string) => new RegExp(`^${s.replace(/[*#%_@.°-]+/g, (m) => `[a-z]{1,${m.length}}`)}$`);
    const [short, exact] = [guess(single(w)), guess(w)];
    return plainRoots.some((p) => short.test(p)) || plainWords.some((p) => exact.test(p));
  });

export const isRude = (raw: string) =>
  isMasked(flatten(raw)) ||
  views(raw).some(
    (v) => hasRoot(v) || has(v, words) || has(v, distress) || has(v.replace(people, '§$&').replace(peopleEn, '£$&'), phrases),
  );

/** Quelqu'un va mal : la réponse devra être douce. */
export const needsCare = (raw: string) => views(raw).some((v) => has(v, distress));
