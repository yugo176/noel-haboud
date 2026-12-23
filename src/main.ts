import { set } from './state';
import { Stage } from './stage';
import { page } from './ui/page';

page();
try {
  const stage = new Stage(document.querySelector<HTMLCanvasElement>('#scene')!);
  await stage.load((part) => set('chargement', part));
  if (import.meta.env.DEV) (await import('./dev')).install(stage);
  stage.start();
} catch (error) {
  // La première image reste affichée : la page n'est jamais vide.
  console.error(error);
  set('phase', 'panne');
}
