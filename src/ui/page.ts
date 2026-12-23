import { get, on, set } from '../state';
import { card } from './card';
import { hint } from './hint';
import { words } from './words';

const $ = <E extends HTMLElement>(q: string) => document.querySelector<E>(q)!;

/** Les mots posés sur la scène : ils suivent l'histoire et s'effacent devant elle. */
export function page() {
  const { body } = document;
  const sound = $<HTMLButtonElement>('#son');

  on('phase', (phase) => (body.dataset.etape = phase));
  on('pres', (near) => body.toggleAttribute('data-pres', near));
  on('chargement', (part) => body.style.setProperty('--charge', String(part)));

  sound.addEventListener('click', () => set('son', !get('son')));
  on('son', (yes) => sound.setAttribute('aria-pressed', String(yes)));
  on('audible', (yes) => (sound.hidden = !yes));

  hint($('#consigne'));
  const wishes = words();
  card(() => wishes.close());
}
