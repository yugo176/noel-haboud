// Liens, adresses, pseudos et numéros : rien de tout cela sur un mur public.
import { fold } from './letters.ts';

/** « exemple (point) com » se lit « exemple.com » ; « Don't worry.Be happy » est fait de deux phrases. */
const plain = (raw: string) =>
  fold(raw.replace(/(?<=\p{Ll})\.(?=\p{Lu}\p{Ll}+ [\p{Ll}\d])/gu, '. ')).replace(/[([{]\s?(?:\.|dot|point)\s?[)\]}]/g, '.');

/** « Feliz Natal. Com amor » : en portugais, « com » veut dire « avec ». */
const COM =
  'com(?! (?:amor|carinho|muit[oa]s?|tod[oa]s?|saudades?|alegria|saude|voces?|paz|fe|meus?|minhas?|a familia|o coracao)(?![a-z]))';
/** Après un point et une espace, une phrase commence : « a todos. Com os avós ». */
const SENTENCE = '(?! com (?:[oa]s|uma?|noss[oa]s?|musica|luz|esperanca)(?![a-z]))';
const SURE =
  `${COM}|net|org|info|biz|fr|eu|be|ch|lu|uk|ru|cn|ee|io|co|gg|ly|tv|app|dev|xyz|ovh|mobi|cloud|site|online|blog|link|click|club` +
  '|shop|store|bet|casino|vip|bzh|paris|top|win|pro|live|fun|space|website|news|world|tech|page|email|agency|life|porn|xxx|sexy|cam|icu' +
  '|tk|ml|ga|cf|pw';
const LINKS = [
  /:\/\/|(?<![a-z])(?:https?|www)/,
  new RegExp(`[a-z0-9-]{2,}\\.(?:${SURE})(?![a-z0-9])`),
  new RegExp(`[a-z0-9-]{2,}\\s?\\.${SENTENCE}\\s?(?:${COM}|net|org|fr)(?![a-z0-9])`),
  new RegExp(`[a-z0-9-]{3,}(?:,| ?[·•] ?)${COM}(?![a-z0-9])`),
  /(?<![a-z])(?:point|dot)\s?(?:com|fr|org|io|be|ch|xyz)(?![a-z])/,
  // « exemple point net », mais pas « un point net ».
  /(?<!(?<![a-z])(?:un|le|ce|du|au|de|premier|dernier) )(?<![a-z])(?:point|dot)\s?net(?![a-z])/,
  /[a-z0-9-]\.[a-z]{2,10}\/[a-z0-9]/,
  /(?<![a-z])(?:bit ?\.? ?ly|youtu ?\.? ?be|discord ?\.? ?gg|t ?\.? ?me) ?\/ ?[a-z0-9]/,
  // .de, .la, .me sont aussi des mots français : un vrai domaine finit le texte, ou suit une invitation.
  /[a-z0-9-]{3,}\.(?:de|it|me|la|ma|us|ca|to|ai|at|pl|pt|nl|cc|ws|fm|in|is|tn|dz)\/?$/m,
  /(?<![a-z])(?:site|cliquez?|visitez?|(?:va|vas|allez|venez|rdv)(?: voir)? sur)\s(?:le |mon |notre )?[a-z0-9-]{3,}\.[a-z]{2,3}(?![a-z])/,
  /(?<![a-z])(?:regardez?|check|tapez?|voir)\s(?:le |mon |notre )?[a-z0-9-]{3,}\.(?:me|it|ai|us|to)(?![a-z])/,
  /(?<![\d.])\d{2,3}(?:\.\d{1,3}){3}(?![\d.])/,
];
export const isLink = (raw: string) => LINKS.some((r) => r.test(plain(raw)));

const NETWORKS =
  '(?:insta(?:gram)?|ig|snap(?:chat)?|tik[ -]?tok|telegram|wh?att?s? ?app?|discord|twitter|bluesky|threads|facebook|fb|messenger|youtube|twitch' +
  '|skype|psn|paypal)';
/** Un mot avec un chiffre ou un tiret bas est un pseudo : « lutin38 », « lea_2010 ». */
const HANDLE = '(?=[a-z_]\\S*[\\d_])[a-z0-9_.-]{4,}';
/** « lutin.magique » n'en est un qu'à côté d'un réseau : ailleurs, c'est une phrase sans espace après son point. */
const DOTTED = '[a-z]{2,}\\.[a-z]{2,}';
/** « 12 bis, » : un numéro de rue, pas une année. */
const HOUSE = '(?<!\\d)(?!(?:19|20)\\d\\d)\\d{1,4}\\s?(?:bis|ter)?\\s?,?\\s';
const CONTACTS = [
  /[^\s@]+@[^\s@]+\.[a-z]{2,}/,
  /[^\s@]+\s?@\s?[^\s@.]+\s?\.\s?(?:com|net|org|fr|eu|be|ch)(?![a-z])/,
  /[a-z0-9._-]{3,}@[a-z0-9-]{3,}/,
  /(?<![a-z])(?:arobase|gmail|hotmail|protonmail|icloud)(?![a-z])|[([{]\s?at\s?[)\]}]/,
  // « @tous », « @maman » et « @Noël » veulent seulement dire « à ».
  new RegExp(
    '(?<![\\w@])@(?!(?:tous|toutes?|tout|toi|moi|vous|bientot|plus|tres|trop|vite|jamais|demain|noel|la|le|l|mon|ma|mes|papa|maman|mam[iy]e?|pap[iy]' +
      '|tata|tatie|tonton|maison|mum|mom|dad|grandma|grandpa|home|all|everyone)(?!\\w))[a-z0-9_.]{2,}',
  ),
  new RegExp(`(?<![a-z])${NETWORKS}\\s?[:=]\\s?[a-z0-9_.]{3,}`),
  new RegExp(`(?<![a-z])${NETWORKS} (?=\\S*[a-z])(?=\\S*[\\d_])[a-z0-9_.-]{3,}`),
  new RegExp(`(?<![a-z])${NETWORKS} (?:- )?${DOTTED}|(?<!\\S)${DOTTED} sur (?:mon )?${NETWORKS}(?![a-z])`),
  // Une flèche ou une main montre le pseudo.
  new RegExp(`(?<![a-z])${NETWORKS}\\s?(?:[\\u2192\\u27a1\\u{1f449}]\\ufe0f?\\s?[a-z0-9_.]{3,}|- ${HANDLE})`, 'u'),
  new RegExp(`(?<!\\S)${HANDLE} sur (?:mon )?${NETWORKS}(?![a-z])`),
  new RegExp(`(?:@|(?<![a-z])(?:ajoutez?|add|follow|suis|suivez)(?:[ -](?:moi|me))?)(?: ?:)? ${HANDLE}`),
  new RegExp(`(?<![a-z])(?:sc|tt|mail|pseudo|compte)(?: ?[:=] ?| )${HANDLE}`),
  /[a-z0-9_]{3,}#(?!20\d\d)\d{4}(?!\d)/,
  new RegExp(`(?<![a-z])mon ${NETWORKS}(?![a-z])`),
  new RegExp(
    `(?<![a-z])(?:ajoute|add|suis|suivez|follow|abonne|rejoi|retrouve|ecris|contacte)[a-z]*[ -](?:moi|nous|me|toi|vous) ` +
      `(?:[a-z]+ ){0,3}${NETWORKS}(?![a-z])`,
  ),
  // Personne n'a besoin de savoir qui habite où. « Le 24, route de nuit » est une date.
  new RegExp(`${HOUSE}(?:rue|avenue|boulevard|bd|allee|impasse|quai|square)\\s(?:(?:de|du|des|la|le)\\s|[dl]['’])`),
  new RegExp(
    `(?<!(?<![a-z])le )${HOUSE}(?:(?:rue|avenue|boulevard|bd|allee|impasse|quai|square)\\s[a-z]{3,}|(?:chemin|route)\\s(?:(?:de|du|des)\\s|d['’]))`,
  ),
];

/** Dix chiffres pile à partir d'un zéro, quels que soient leurs séparateurs. Une date suivie d'une heure ou d'une autre date n'en est pas. */
const TEN =
  /(?<!\d[ .\/:-]?)(?!\d\d([.\/-])(?:0[1-9]|1[0-2])\1(?:(?:19|20)?\d\d ?(?:[01]?\d|2[0-3]) ?(?:h|:[0-5]\d)|(?:19|20)\d\d - ))(?!(?:\d\d ?h ){2})0[1-9](?:[ .\/:h-]{0,3}\d){8}(?![ .\/:h-]{0,3}\d)/;

const NUMBERS =
  'zero un deux trois quatre cinq six sept huit neuf dix onze douze treize quatorze quinze seize vingt trente quarante cinquante soixante'.split(' ');
/** « zéro six douze » devient « 0 6 12 » ; les années, les heures et les dates sont mises de côté (_). */
const digits = (s: string) =>
  s
    .replaceAll('_', ' ')
    .replace(/[a-z]+/g, (w) => {
      const n = NUMBERS.indexOf(w);
      return n < 0 ? w : String(n < 17 ? n : (n - 15) * 10);
    })
    .replace(/(?<![a-z\d])o(?=\s?\d)/g, '0')
    .replace(/(?<!\d)(?:19|20)\d\d(?!\d)/g, '_')
    .replace(/(?<![\d:])(?:[01]?\d|2[0-3]):[0-5]\d(?![\d:])/g, '_')
    .replace(/(?<![\dh])(?:[01]?\d|2[0-4]) ?h ?(?:[0-5]\d)?(?![a-z\d])/g, '_')
    .replace(/(?<![\d.\/-])(?:0?[1-9]|[12]\d|3[01])(?:([.\/-])(?:0?[1-9]|1[0-2])\1(?:\d\d|_)|\/(?:0?[1-9]|1[0-2]))(?![\d.\/-])/g, '_');

const PHONES = [
  // Français et voisins : 06, puis sept chiffres au moins, quels que soient les mots glissés entre eux.
  /(?<!\d)0[^\d_]{0,3}[1-9](?:[^\d_]{0,15}\d){7,}/,
  // Le même sans son zéro : « 6 39 98 12 34 », ou avec l'indicatif sans son plus.
  /(?<![\d_] ?)(?:33[ .-]?[1-9]|[67])(?:[ .-]?\d\d){4}(?![ .-]?[\d_])/,
  // International, par + ou 00. « +10 000 000 de bisous » passe.
  /(?:\+|(?<!\d)00)(?!\s?\d{1,3}(?:[ .]?000){2,}(?!\d))[^\d_]{0,3}[1-9](?:[^\d_]{0,6}\d){7,}/,
  // Neuf chiffres d'affilée, sauf un nombre rond ou un seul chiffre répété ; puis la forme américaine.
  /(?<!\d)(?!\d{1,3}0{6,}(?!\d))(?!(\d)\1+(?!\d))\d{9,}/,
  /(?<!\d)\(?\d{3}\)?[ .-]{1,2}\d{3}[ .-]\d{4}(?!\d)/,
];
export function isContact(raw: string): boolean {
  const s = plain(raw);
  const n = digits(s);
  return TEN.test(s) || CONTACTS.some((r) => r.test(s)) || PHONES.some((r) => r.test(n));
}
