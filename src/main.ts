import type { Attente } from './attente/attente';
import { Sound } from './audio/sound';
import { giftIn } from './gift';
import { on, set } from './state';
import { Stage } from './stage';
import { page } from './ui/page';
import { postcard } from './ui/postcard';

/** Toute la page, une fois son code arrivé. wait : ce qu'on regarde en attendant. */
export async function start(wait: Attente) {
  page();
  on('chargement', (part) => wait.report(part));
  try {
    const stage = new Stage(document.querySelector<HTMLCanvasElement>('#scene')!);
    await stage.load(wait, (part) => set('chargement', part));
    const sound = new Sound();
    stage.story.clock = () => sound.since;
    stage.hang.onSound = (what, pan, high) => {
      if (what === 'branche') return sound.chime(high, 0.34, pan);
      sound.pierce(0.2, pan);
      sound.drip(0.45, what === 'sort', pan);
    };
    stage.lueurs.onLand = () => {
      sound.drip(0.4, false);
      sound.chime(0, 0.22);
    };
    stage.onCross = () => sound.pierce(0.45);
    // Une étoile filante : la plus aiguë des notes, tout bas.
    on('filante', (count) => count && sound.chime(1, 0.15));
    // Chaque vœu a sa note : la même à chaque lecture.
    on('voeu', (wish) => wish && sound.chime(([...wish.id].reduce((n, c) => n + c.charCodeAt(0), 0) % 8) / 8, 0.18));
    // Un navigateur n'accepte le son qu'à la fin d'un geste. Après un long appui, certains iPhone refusent pointerup et acceptent touchend.
    for (const end of ['pointerup', 'touchend', 'keyup', 'click']) addEventListener(end, () => sound.unlock());
    postcard(stage);
    // Un sapin offert arrive avec l'adresse de la page.
    const gift = giftIn(location.hash);
    if (gift) {
      set('palette', gift.palette);
      stage.receive(gift);
    }
    addEventListener('hashchange', () => giftIn(location.hash) && location.reload());
    if (import.meta.env.DEV) (await import('./dev')).install(stage, sound);
    await wait.melt();
    stage.start();
    setTimeout(() => wait.leave(), 2000);
  } catch (error) {
    // La première image reste affichée : la page n'est jamais vide.
    console.error(error);
    set('phase', 'panne');
    wait.leave();
  }
}
