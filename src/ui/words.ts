import { get, on, set } from '../state';
import { PALETTES } from '../tree/palettes';
import { watchWishes } from '../wishes/client';
import { WishPanel } from '../wishes/panel';

const BREATH = 2800; // millisecondes laissées à l'étoile avant que les mots arrivent
const LEAVE = 400; // et aux mots pour s'en aller, quand on change de côté
const button = (id: string) => document.querySelector<HTMLButtonElement>(`#${id}`)!;

/** Les trois mots posés sur la glace une fois le sapin allumé. Renvoie le panneau des vœux. */
export function words() {
  const { body } = document;
  const [decorate, wish, cross, back] = [button('decorer'), button('voeux'), button('traverser'), button('revenir')];
  const panel = new WishPanel(body, (sent) => set('confie', sent));
  let rested = false;
  let leaving = false;
  let follow = false;
  let timer = 0;

  // Chaque mot a son reflet, que la feuille de style dessine sous lui.
  for (const b of [decorate, wish, cross, back]) b.dataset.mot = b.textContent;

  /** Ceux de la neige, celui de l'autre côté, ou aucun. */
  const place = () => {
    const side = !rested || leaving || get('passage') ? '' : get('dessous') ? 'glace' : 'neige';
    if (body.dataset.mots === side) return;
    body.dataset.mots = side;
    // Le mot touché a disparu : celui qui le remplace prend la main à sa place.
    if (side && follow) (side === 'glace' ? back : cross).focus({ preventScroll: true });
    if (side) follow = false;
  };
  /** Les mots s'en vont d'abord ; ceux de l'autre côté attendent que la scène ait fini de basculer. */
  const go = (below: boolean) => {
    leaving = follow = true;
    panel.close();
    set('outil', null);
    set('dessous', below);
    window.setTimeout(() => {
      leaving = false;
      place();
    }, LEAVE);
  };

  // Toucher un mot, c'est choisir de rester : on n'invite plus à rallumer le sapin.
  for (const b of [decorate, wish, cross]) b.addEventListener('click', () => set('seul', false));
  decorate.addEventListener('click', () => {
    panel.close();
    set('outil', get('outil') ? null : 'decorer');
  });
  wish.addEventListener('click', () => {
    set('outil', null);
    panel.open(wish);
  });
  cross.addEventListener('click', () => go(true));
  back.addEventListener('click', () => go(false));

  on('phase', (phase) => {
    clearTimeout(timer);
    rested = follow = false;
    place();
    if (phase !== 'allume') return set('outil', null);
    timer = window.setTimeout(() => {
      rested = true;
      place();
    }, BREATH);
  });
  on('dessous', place);
  on('passage', place);
  on('outil', (tool) => {
    decorate.setAttribute('aria-pressed', String(tool === 'decorer'));
    body.toggleAttribute('data-decor', tool === 'decorer');
  });
  watchWishes(({ open }) => (wish.hidden = !open));
  palettes(document.querySelector('#palettes')!);
  return panel;
}

/** Une paire de boules de verre par palette : on choisit celles qu'on accroche. */
function palettes(row: Element) {
  const choices = PALETTES.map(({ name, css }, i) => {
    const label = document.createElement('label');
    const input = document.createElement('input');
    Object.assign(input, { type: 'radio', name: 'palette', value: String(i) });
    input.addEventListener('change', () => set('palette', i));
    label.style.setProperty('--n', String(i));
    const title = document.createElement('span');
    title.textContent = name;
    label.append(input, ...css.map((color) => {
      const ball = document.createElement('i');
      ball.style.setProperty('--teinte', color);
      return ball;
    }), title);
    row.append(label);
    return input;
  });
  on('palette', (i) => (choices[i]!.checked = true));
}
