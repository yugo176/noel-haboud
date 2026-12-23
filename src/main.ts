import { set } from './state';
import { Stage } from './stage';

const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
const stage = new Stage(canvas);
await stage.load((part) => set('chargement', part));
if (import.meta.env.DEV) (await import('./dev')).install(stage);
stage.start();
