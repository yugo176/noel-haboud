import { CLEAR, Pane } from './glace';
import type { News, Order } from './ordres';

/**
 * La vitre vit dans son propre fil : elle reste fluide pendant que la page prépare le sapin.
 * Le doigt écrit au rythme du chargement, sans jamais aller plus vite qu'une main.
 */

/** Durées en secondes : la première fois, puis pour qui connaît déjà la page. */
const TIMES = { first: { write: 3, melt: 3.4 }, again: { write: 1.7, melt: 2.4 } } as const;
const WORD = 0.862; // le mot est écrit, les coulures commencent
const LOADED = 0.5; // avancement quand le sapin est arrivé : il reste à le préparer
const BUDGET = 1.15e6; // pixels

const scope = self as unknown as { postMessage(m: unknown): void; onmessage: ((e: MessageEvent<Order>) => void) | null; requestAnimationFrame(f: (now: number) => void): number; close(): void };
const tell = (news: News) => scope.postMessage(news);

let pane: Pane | undefined;
let times: (typeof TIMES)[keyof typeof TIMES] = TIMES.first;
let size: [number, number] = [1, 1];
/** Part de la définition gardée si la puce peine. */
let share = 1;
let part = 0;
let ready = false;
let hold = false;
let time = 0;
let written = 0;
let thaw = 0;
let told = false;
let last = 0;
let late = 0;
let turn = 0;

function fit() {
  if (!pane) return;
  const [w, h] = size;
  const k = Math.min(1, Math.sqrt(BUDGET / (w * h))) * share;
  Object.assign(pane.canvas, { width: Math.round(w * k), height: Math.round(h * k) });
}

function step(now: number) {
  if (!pane) return;
  const gap = last ? now - last : 16;
  last = now;
  if (hold) return void scope.requestAnimationFrame(step);
  const dt = Math.min(0.05, gap / 1000);
  time += dt;
  // Le doigt suit le téléchargement ; s'il le rattrape, il ralentit sans jamais s'arrêter tout à fait.
  // Pendant que la puce prépare le sapin, le mot est écrit : seules quelques gouttes coulent, et un à-coup ne se voit pas.
  const goal = part < LOADED ? (part / LOADED) * WORD : WORD + 0.02 + ((part - LOADED) / (1 - LOADED)) * 0.22;
  const pace = Math.max(Math.min(1, (goal - written) * 9), written < 0.8 ? 0.05 : 0);
  if (time > 0.35) written = Math.min(1.1, written + (pace * dt) / times.write);
  if (!told && written >= WORD) {
    told = true;
    tell('ecrite');
  }
  if (ready && written > WORD + 0.05) {
    if (!thaw) tell('fond');
    thaw = Math.min(1, thaw + dt / times.melt);
  }
  // Une puce modeste dessine moins de points : le givre est doux, cela ne se voit pas.
  late = gap > 30 ? late + 1 : Math.max(0, late - 0.25);
  if (late > 9 && share > 0.5 && !thaw) {
    share *= 0.8;
    late = 0;
    fit();
  }
  // Une fois le mot écrit, deux images sur trois laissent la puce au sapin : les gouttes sont lentes.
  if (!told || thaw || ++turn % 3 === 0) pane.draw(time, Math.max(0, written), thaw * thaw * (3 - 2 * thaw) * CLEAR);
  if (thaw < 1) return void scope.requestAnimationFrame(step);
  tell('fondue');
}

scope.onmessage = async ({ data }) => {
  if ('size' in data) size = data.size;
  if ('canvas' in data) {
    try {
      times = data.brief ? TIMES.again : TIMES.first;
      pane = new Pane(data.canvas, data.tall);
      fit();
      await pane.load(data.images);
      pane.draw(0, 0, 0);
      tell('gelee');
      scope.requestAnimationFrame(step);
    } catch (error) {
      console.warn(error);
      pane = undefined;
      tell('panne');
    }
  } else if ('size' in data) fit();
  else if ('part' in data) part = data.part;
  else if ('hold' in data) hold = data.hold;
  else ready = true;
};
