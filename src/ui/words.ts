import { get, on, set } from '../state';
import { PALETTES } from '../tree/palettes';
import { watchWishes } from '../wishes/client';
import { WishPanel } from '../wishes/panel';

const BREATH = 2800; // millisecondes laissées à l'étoile avant que les mots arrivent
const LEAVE = 400; // et aux mots pour s'en aller, quand on change de côté
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const button = (id: string) => document.querySelector<HTMLButtonElement>(`#${id}`)!;

/** Les trois mots posés sur la glace une fois le sapin allumé. Renvoie le panneau des vœux. */
export function words() {
  const { body } = document;
  const [decorate, wish, cross, back, ask] = [button('decorer'), button('voeux'), button('traverser'), button('revenir'), button('souhaiter')];
  const panel = new WishPanel(body, (sent) => set('confie', sent));
  let rested = false;
  let leaving = false;
  let follow = false;
  let timer = 0;

  // Chaque mot a son reflet, que la feuille de style dessine sous lui.
  for (const b of [decorate, wish, cross, back, ask]) b.dataset.mot = b.textContent;

  /** Ceux de la neige, celui de l'autre côté, ou aucun. */
  const place = () => {
    const early = get('phase') === 'chargement';
    const side = early ? 'neige' : !rested || leaving || get('tour') || get('passage') ? '' : get('dessous') ? 'glace' : 'neige';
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
    // Un mot doré se range quand on le touche à nouveau. Mais celui qui lit un vœu veut sans doute écrire le sien.
    if (panel.writing) return panel.close();
    set('outil', null);
    panel.open(wish);
  });
  ask.addEventListener('click', () => (panel.writing ? panel.close() : panel.open(ask)));
  cross.addEventListener('click', () => go(true));
  back.addEventListener('click', () => go(false));

  on('phase', (phase) => {
    clearTimeout(timer);
    rested = follow = false;
    // Pendant le chargement, un premier tracé à blanc : le moment venu, la puce sait déjà dessiner les mots et l'image n'hésite pas.
    for (const el of document.querySelectorAll<HTMLElement>('.mots, #sapin')) el.inert = phase === 'chargement';
    place();
    if (phase !== 'allume') return set('outil', null);
    timer = window.setTimeout(() => {
      rested = true;
      place();
    }, BREATH);
  });
  on('dessous', place);
  on('passage', place);
  on('tour', place);
  on('outil', (tool) => {
    decorate.setAttribute('aria-pressed', String(tool === 'decorer'));
    body.toggleAttribute('data-decor', tool === 'decorer');
  });
  /** Un mot de plus dans la rangée : s'il arrive après les autres, son voisin lui fait doucement de la place. */
  const join = (word: HTMLElement, next: HTMLElement, there: boolean) => {
    const from = next.offsetLeft;
    word.hidden = false;
    if (there && !calm.matches) next.animate({ translate: [`${from - next.offsetLeft}px`, '0px'] }, { duration: 1100, easing: 'cubic-bezier(.45, 0, .2, 1)' });
  };
  // Une étoile filante passe : on peut faire un vœu sans revenir à la neige. Si le lac ne prend plus de vœux, on le fait en silence.
  on('filante', (count) => {
    if (count && ask.hidden && !wish.hidden) join(ask, back, body.dataset.mots === 'glace');
  });
  watchWishes(({ open }) => {
    const there = body.dataset.mots === 'neige';
    // Un silence du lac n'emporte pas un mot qu'on a sous les yeux : le panneau saura le dire.
    if (wish.hidden === !open || (there && !open)) return;
    if (open) join(wish, cross, there);
    else wish.hidden = true;
  });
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
