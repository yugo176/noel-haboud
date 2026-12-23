import { Sound } from './audio/sound';
import { giftIn } from './gift';
import { set } from './state';
import { Stage } from './stage';
import { page } from './ui/page';
import { postcard } from './ui/postcard';

page();
try {
  const stage = new Stage(document.querySelector<HTMLCanvasElement>('#scene')!);
  await stage.load((part) => set('chargement', part));
  const sound = new Sound();
  stage.story.clock = () => sound.since;
  stage.hang.onSound = (what, pan) => sound.play(what, what === 'verre' ? { level: 0.4, rate: 0.9 + Math.random() * 0.3, pan } : { level: 0.2, rate: 1.5 + Math.random() * 0.4, pan });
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
  stage.start();
} catch (error) {
  // La première image reste affichée : la page n'est jamais vide.
  console.error(error);
  set('phase', 'panne');
}
