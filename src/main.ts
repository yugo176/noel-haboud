import { set } from './state';
import { Stage } from './stage';
import { page } from './ui/page';

page();
const stage = new Stage(document.querySelector<HTMLCanvasElement>('#scene')!);
await stage.load((part) => set('chargement', part));
if (import.meta.env.DEV) (await import('./dev')).install(stage);
stage.start();
