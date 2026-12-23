import type { WebGLRenderer } from 'three';
import type { News, Order } from './ordres';

const SAFE = 15_000; // au-delà, on se passe de la vitre
const LONG = 5000; // une attente ordinaire est presque finie
const tall = matchMedia('(max-aspect-ratio: 85/100)').matches;
const kind = tall ? 'haute' : 'large';
const PICTURES = {
  givre: '/attente/givre.webp',
  mot: '/attente/mot.webp',
  demi: `/attente/demi-${kind}.webp`,
  flou: `/attente/flou-${kind}.webp`,
  halo: `/attente/halo-${kind}.webp`,
};
/** Dans leurs vraies couleurs : c'est la vitre qui les transforme. */
const RAW = { colorSpaceConversion: 'none', premultiplyAlpha: 'none' } as const;

const stored = (store: () => Storage, key: string, value?: string) => {
  try {
    if (value !== undefined) store().setItem(key, value);
    return store().getItem(key);
  } catch {
    return null; // navigation privée
  }
};

/** L'image est là. Sans decode() : un onglet ouvert à l'arrière-plan peut le laisser sans réponse. */
const arrived = (img: HTMLImageElement) =>
  new Promise<void>((done, fail) => {
    if (img.complete) return void done();
    img.addEventListener('load', () => done(), { once: true });
    img.addEventListener('error', () => fail(new Error('le lac manque')), { once: true });
  });

/** Laisse le navigateur respirer. Un onglet caché ralentit ses minuteurs, pas ses messages. */
const turn = () =>
  new Promise<void>((done) => {
    if (!document.hidden) return void setTimeout(done, 1);
    const { port1, port2 } = new MessageChannel();
    port1.onmessage = () => done();
    port2.postMessage(0);
  });

/**
 * Ce qu'on voit pendant que le sapin se prépare : une vitre gelée où un doigt écrit « Noël », puis qui fond.
 * Si le navigateur ne peut pas la dessiner à part, la première image de la page la remplace.
 */
export class Attente {
  private worker: Worker | null = null;
  private canvas: HTMLCanvasElement | null = null;
  private heard = new Set<News>();
  private waiting: { news: News; done: () => void }[] = [];
  private steps = 0;

  constructor() {
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
    // Après une panne de la puce, le visiteur retrouve son sapin tout de suite.
    const back = !!stored(() => sessionStorage, 'sapin-allume');
    if (calm || back || !('transferControlToOffscreen' in HTMLCanvasElement.prototype)) this.leave();
    else void this.open();
  }

  private async open() {
    try {
      const worker = (this.worker = new Worker(new URL('./fil.ts', import.meta.url), { type: 'module' }));
      worker.onerror = () => this.hear('panne');
      worker.onmessage = ({ data }: MessageEvent<News>) => this.hear(data);
      const get = async (url: string) => {
        const res = await fetch(url);
        if (!res.ok) throw new Error(`${url} : ${res.status}`);
        return res.blob();
      };
      // Le lac est déjà dans la page : on ne le télécharge pas deux fois.
      const lake = document.querySelector<HTMLImageElement>('.affiche img')!;
      const [givre, mot, demi, flou, halo, net] = await Promise.all([
        get(PICTURES.givre), get(PICTURES.mot), get(PICTURES.demi), get(PICTURES.flou), get(PICTURES.halo),
        arrived(lake).then(() => createImageBitmap(lake, RAW)),
      ]);
      if (!this.worker) return;
      const canvas = (this.canvas = document.createElement('canvas'));
      canvas.className = 'vitre';
      canvas.setAttribute('aria-hidden', 'true');
      document.querySelector('.affiche')!.after(canvas);
      const drawn = canvas.transferControlToOffscreen();
      const brief = !!stored(() => localStorage, 'sapin-vu');
      stored(() => localStorage, 'sapin-vu', '1');
      const images = { givre, mot, net, demi, flou, halo };
      this.say({ canvas: drawn, images, tall, brief, size: this.size }, [drawn, net]);
      addEventListener('resize', this.fit);
    } catch (error) {
      console.warn(error);
      this.hear('panne');
    }
  }

  private get size(): [number, number] {
    return [innerWidth * devicePixelRatio, innerHeight * devicePixelRatio];
  }

  private fit = () => this.say({ size: this.size });

  private say(order: Order, given: Transferable[] = []) {
    this.worker?.postMessage(order, given);
  }

  private hear(news: News) {
    this.heard.add(news);
    if (news === 'gelee' || news === 'fond') document.body.dataset.vitre = news;
    if (news === 'panne') this.leave();
    this.waiting = this.waiting.filter((w) => !(w.news === news && (w.done(), true)));
  }

  /** Attend une nouvelle de la vitre, sans jamais bloquer la page si elle ne vient pas. */
  private until(news: News, limit = SAFE): Promise<void> {
    if (!this.worker || this.heard.has(news)) return Promise.resolve();
    return new Promise((done) => {
      this.waiting.push({ news, done });
      setTimeout(done, limit);
    });
  }

  /** La vitre passe la première : une fois la puce occupée par le sapin, elle attendrait son tour devant un écran vide. */
  shown() {
    return this.until('gelee', 3000);
  }

  /** Le doigt avance avec le chargement, de 0 à 1. */
  report(part: number) {
    this.say({ part });
  }

  /**
   * Attend que la puce ait fini ce qu'on vient de lui demander : la vitre a le temps de montrer son image.
   * Si la puce est lente ou déjà occupée ailleurs, on s'arrête moins souvent, pour ne pas faire durer l'attente.
   */
  async breathe(r: WebGLRenderer) {
    if (!this.worker || ++this.steps % (performance.now() > LONG ? 4 : 1)) return;
    const gl = r.getContext() as WebGL2RenderingContext;
    const fence = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const start = performance.now();
    do await turn();
    while (fence && gl.clientWaitSync(fence, 0, 0) === gl.TIMEOUT_EXPIRED && performance.now() - start < 500);
    gl.deleteSync(fence);
  }

  /** Une fois le mot écrit, la vitre garde son image un instant : on peut mesurer la puce sans être gêné par elle. */
  async quiet(run: () => void) {
    await this.until('ecrite');
    this.say({ hold: true });
    if (this.worker) await new Promise((done) => setTimeout(done, 30));
    run();
    this.say({ hold: false });
  }

  /** Tout est prêt : la vitre fond. Se termine quand on voit le lac. */
  async melt() {
    this.say({ ready: true });
    await this.until('fondue');
  }

  /** Le vrai lac a pris la place de son image. */
  leave() {
    const { canvas, worker } = this;
    this.worker = this.canvas = null;
    this.waiting.forEach((w) => w.done());
    this.waiting = [];
    delete document.body.dataset.vitre;
    removeEventListener('resize', this.fit);
    worker?.terminate();
    canvas?.remove();
  }
}
