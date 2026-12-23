import { get, on, set, type Phase } from '../state';

const $ = <E extends HTMLElement>(q: string) => document.querySelector<E>(q)!;
const finger = matchMedia('(pointer: coarse)');

/** Une seule phrase à la fois, et rien du tout pendant que la lumière monte. \u2060 : jamais de retour à la ligne après ce trait d'union. */
function hint(phase: Phase, full: boolean): string {
  if (phase === 'panne') return 'Ce navigateur ne sait pas animer le sapin. Essayez avec une version récente de Chrome, Safari ou Firefox.';
  const touch = finger.matches;
  if (phase === 'appel' && full) return 'Relâchez.';
  if (phase === 'allume' && get('seul')) return touch ? 'Posez le doigt sur la glace pour l’allumer vous-\u2060même.' : 'Appuyez sur la glace pour l’allumer vous-\u2060même.';
  if (phase !== 'ouverture') return '';
  if (get('hatif')) return touch ? 'Gardez le doigt un peu plus longtemps.' : 'Gardez le bouton enfoncé un peu plus longtemps.';
  return touch ? 'Posez le doigt sur la glace. Gardez-le.' : 'Appuyez sur la glace. Ne relâchez pas.';
}

/** Les mots posés sur la scène : ils suivent l'histoire et s'effacent devant elle. */
export function page() {
  const say = $('#consigne');
  const sound = $<HTMLButtonElement>('#son');
  let shown = '';
  let wait = 0;

  const tell = (text: string) => {
    if (text === shown) return;
    shown = text;
    say.classList.add('change');
    clearTimeout(wait);
    wait = window.setTimeout(() => {
      say.textContent = text;
      if (text) say.classList.remove('change');
    }, say.textContent ? 260 : 0);
  };
  const refresh = () => tell(hint(get('phase'), get('geste') >= 1));

  on('phase', (phase) => {
    document.body.dataset.etape = phase;
    refresh();
  });
  on('pres', (near) => document.body.toggleAttribute('data-pres', near));
  on('geste', (now, before) => {
    if (now >= 1 !== before >= 1) refresh();
  });
  on('chargement', (part) => document.body.style.setProperty('--charge', String(part)));
  finger.addEventListener('change', refresh);

  sound.addEventListener('click', () => set('son', !get('son')));
  on('son', (yes) => sound.setAttribute('aria-pressed', String(yes)));
  on('audible', (yes) => (sound.hidden = !yes));
}
