import { Sound } from './audio/sound';
import { set } from './state';
import { Stage } from './stage';
import { page } from './ui/page';

page();
try {
  const stage = new Stage(document.querySelector<HTMLCanvasElement>('#scene')!);
  await stage.load((part) => set('chargement', part));
  const sound = new Sound();
  stage.story.clock = () => sound.since;
  // Un navigateur n'accepte le son qu'à la fin d'un geste. Après un long appui, certains iPhone refusent pointerup et acceptent touchend.
  for (const end of ['pointerup', 'touchend', 'keyup', 'click']) addEventListener(end, () => sound.unlock());
  if (import.meta.env.DEV) (await import('./dev')).install(stage, sound);
  stage.start();
} catch (error) {
  // La première image reste affichée : la page n'est jamais vide.
  console.error(error);
  set('phase', 'panne');
}
