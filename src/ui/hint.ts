import { get, on } from '../state';

const FULL = 160; // boules que le lac peut prêter
const LATER = 5800; // millisecondes après l'étoile : les mots arrivent d'abord, la phrase ensuite
const finger = matchMedia('(pointer: coarse)');

/** Ce que le visiteur sait déjà : on ne le lui redit pas. */
const known = { boules: false, voeux: false, dessous: false, offert: false };

/**
 * Une phrase. Si elle ne doit pas s'attarder : combien de secondes elle reste, et ce que le visiteur sait ensuite.
 * \n : là où elle peut aller à la ligne. \u2060 : jamais de retour à la ligne après ce trait d'union.
 */
type Line = [text: string, stay?: number, lesson?: keyof typeof known];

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
  if (phase !== 'allume' || get('passage')) return [''];
  const wishes = get('voeux').length > 0;
  if (get('dessous')) return known.dessous ? [''] : [wishes ? 'D’ici, les vœux sont des étoiles.' : 'De ce côté, il n’a jamais neigé.', 8, 'dessous'];
  if (get('seul')) return [touch ? 'Posez le doigt sur la glace\npour l’allumer vous-\u2060même.' : 'Appuyez sur la glace\npour l’allumer vous-\u2060même.'];
  if (get('outil') === 'decorer') {
    if (get('boules') >= FULL && !known.boules) return ['Le lac n’a plus de boules.\nVotre sapin est complet.'];
    if (!get('boules')) return ['Il reste des boules sous la glace.\nTouchez une branche.'];
    return [known.boules ? '' : 'Touchez une autre branche,\nou une de vos boules pour la rendre au lac.'];
  }
  if (settled && get('offert') !== null && !known.offert) {
    const n = get('boules');
    return [`${get('offert') || 'Quelqu’un'} a accroché ${n > 1 ? `${n} boules` : 'une boule'} pour vous.`, 9, 'offert'];
  }
  if (settled && wishes && !known.voeux && !get('voeu')) return ['Touchez une lueur sous la glace\u00a0:\nc’est un vœu.', 14, 'voeux'];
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
  let end = 0;
  let later = 0;
  let settled = false;

  const refresh = () => {
    const [text, stay = 0, lesson] = line(settled);
    if (text === shown) return;
    shown = text;
    clearTimeout(swap);
    clearTimeout(end);
    say.classList.add('change');
    swap = window.setTimeout(() => {
      say.replaceChildren(...(text ? pieces(text) : []));
      // La place et la couleur changent avec la phrase, pendant qu'on ne la voit pas.
      say.toggleAttribute('data-haut', get('phase') === 'allume');
      say.toggleAttribute('data-givre', get('dessous'));
      if (text) say.classList.remove('change');
    }, say.hasChildNodes() ? 260 : 0);
    if (!lesson) return;
    end = window.setTimeout(() => {
      known[lesson] = true;
      refresh();
    }, stay * 1000);
  };

  on('phase', (phase) => {
    clearTimeout(later);
    settled = false;
    if (phase === 'allume') {
      later = window.setTimeout(() => {
        settled = true;
        refresh();
      }, LATER);
    }
    refresh();
  });
  on('geste', (now, before) => {
    if (now >= 1 !== before >= 1) refresh();
  });
  on('boules', (hung, before) => {
    if (hung > 2 && hung === before + 1) known.boules = true;
    refresh();
  });
  on('voeu', (wish) => {
    if (wish) known.voeux = true;
    refresh();
  });
  // Chaque passage de l'autre côté mérite à nouveau sa phrase.
  on('dessous', () => {
    known.dessous = false;
    refresh();
  });
  for (const key of ['seul', 'outil', 'passage', 'voeux'] as const) on(key, refresh);
  finger.addEventListener('change', refresh);
}
