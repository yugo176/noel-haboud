import { get, on } from '../state';

const FULL = 160; // boules que le lac peut prêter
const LATER = 5800; // millisecondes après l'étoile : les mots arrivent d'abord, la phrase ensuite
const AFTER = 3000; // et après le tour du sapin, qui les a fait attendre
const finger = matchMedia('(pointer: coarse)');

/** Secondes pendant lesquelles on montre encore les phrases de passage. À zéro, le visiteur sait : on ne le lui redit pas. */
const left = { voeux: 14, dessous: 8, offert: 9, filante: 0 };
/** Il a déjà accroché trois boules : il sait faire. */
let skilled = false;
/** Il a déjà confié un vœu : on ne l'y invite plus. */
let wished = false;

/**
 * Une phrase, et le compte où elle puise si elle ne doit pas s'attarder.
 * \n : là où elle peut aller à la ligne. \u2060 : jamais de retour à la ligne après ce trait d'union.
 */
type Line = [text: string, spend?: keyof typeof left];

/** Une seule phrase à la fois, et rien du tout pendant que la lumière monte. */
function line(settled: boolean): Line {
  const touch = finger.matches;
  const phase = get('phase');
  if (phase === 'panne') return ['Ce navigateur ne sait pas animer le sapin. Essayez avec une version récente de Chrome, Safari ou Firefox.'];
  if (phase === 'appel') return [get('geste') >= 1 ? 'Relâchez.' : ''];
  if (phase === 'ouverture') {
    if (get('hatif')) return [touch ? 'Gardez le doigt un peu plus longtemps.' : 'Gardez le bouton enfoncé un peu plus longtemps.'];
    const from = get('offert');
    const gift = from === null ? '' : `${from || 'Quelqu’un'} a décoré ce sapin pour vous.\n`;
    return [gift + (touch ? 'Posez le doigt sur la glace. Gardez-le.' : 'Appuyez sur la glace. Ne relâchez pas.')];
  }
  if (phase !== 'allume' || get('passage') || get('tour')) return [''];
  const wishes = get('voeux').length > 0;
  if (get('dessous') && left.filante) return ['Une étoile filante…\nFaites un vœu.', 'filante'];
  if (get('dessous')) return left.dessous ? [wishes ? 'D’ici, les vœux sont des étoiles.\nTouchez-en une.' : 'De ce côté, il n’a jamais neigé.', 'dessous'] : [''];
  if (get('seul')) return [touch ? 'Posez le doigt sur la glace\npour l’allumer vous-\u2060même.' : 'Appuyez sur la glace\npour l’allumer vous-\u2060même.'];
  if (get('outil') === 'decorer') {
    if (get('boules') >= FULL && !skilled) return ['Le lac n’a plus de boules.\nVotre sapin est complet.'];
    if (!get('boules')) return ['Il reste des boules sous la glace.\nTouchez une branche.'];
    return [skilled ? '' : 'Touchez une autre branche,\nou une de vos boules pour la rendre au lac.'];
  }
  if (settled && get('offert') !== null && left.offert) {
    const n = get('boules');
    return [`${get('offert') || 'Quelqu’un'} a accroché ${n > 1 ? `${n} boules` : 'une boule'} pour vous.`, 'offert'];
  }
  if (settled && wishes && left.voeux && !get('voeu')) return ['Touchez une lueur sous la glace\u00a0:\nc’est un vœu.', 'voeux'];
  return [''];
}

/** Chaque idée tient dans son propre morceau : la feuille de style coupe entre deux, jamais au milieu. */
const pieces = (text: string) =>
  text.split('\n').flatMap((idea) => {
    const span = document.createElement('span');
    span.textContent = idea;
    return [span, ' '];
  });

/** La consigne : une phrase posée près des mots, qui change en silence et s'efface d'elle-même. */
export function hint(say: HTMLElement) {
  let shown = '';
  let swap = 0;
  let count = 0;
  let later = 0;
  let settled = false;

  const refresh = () => {
    const [text, spend] = line(settled);
    if (text === shown) return;
    shown = text;
    clearTimeout(swap);
    clearInterval(count);
    say.classList.add('change');
    swap = window.setTimeout(() => {
      say.replaceChildren(...(text ? pieces(text) : []));
      // La place et la couleur changent avec la phrase, pendant qu'on ne la voit pas.
      say.toggleAttribute('data-haut', get('phase') === 'allume');
      say.toggleAttribute('data-etage', get('outil') === 'decorer');
      say.toggleAttribute('data-givre', get('dessous'));
      if (text) say.classList.remove('change');
    }, say.hasChildNodes() ? 260 : 0);
    if (!spend) return;
    // Seules comptent les secondes où on la voit : elle se cache de près, et derrière une plaque de glace.
    count = window.setInterval(() => {
      if (+getComputedStyle(say).opacity > 0.5 && !--left[spend]) refresh();
    }, 1000);
  };

  const wait = (time: number) => {
    clearTimeout(later);
    settled = false;
    if (get('phase') === 'allume') {
      later = window.setTimeout(() => {
        settled = true;
        refresh();
      }, time);
    }
    refresh();
  };
  on('phase', () => wait(LATER));
  on('tour', () => wait(AFTER));
  on('geste', (now, before) => {
    if (now >= 1 !== before >= 1) refresh();
  });
  // Une à la fois : les boules d'un sapin offert arrivent toutes ensemble, et n'apprennent rien.
  on('boules', (hung, before) => {
    skilled ||= hung > 2 && hung === before + 1;
    refresh();
  });
  on('voeu', (wish) => {
    if (wish) left.voeux = 0;
    refresh();
  });
  // Chaque passage de l'autre côté mérite à nouveau sa phrase.
  on('dessous', () => {
    left.dessous = 8;
    left.filante = 0;
    refresh();
  });
  on('filante', (count) => {
    if (!count || wished) return;
    left.filante = 8;
    left.dessous = 0;
    refresh();
  });
  on('confie', (wish) => {
    if (!wish) return;
    wished = true;
    left.filante = 0;
    refresh();
  });
  for (const key of ['seul', 'outil', 'passage', 'voeux'] as const) on(key, refresh);
  finger.addEventListener('change', refresh);
}
