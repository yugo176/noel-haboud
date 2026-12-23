import * as T from 'three';
import { Pipeline } from './render/pipeline';
import { densityFor, LEVELS, levelFor, partFor, PROBE, Watch, type Quality } from './render/quality';
import { M, U } from './render/shared';
import { Flakes } from './scene/flakes';
import { Lueurs } from './scene/lueurs';
import { FRAMES, opening, Orbit, reveal } from './scene/orbit';
import { forest } from './scene/panorama';
import { World } from './scene/world';
import { get, on, set, type Wish } from './state';
import { Crack } from './story/crack';
import { Story } from './story/story';
import { Sparkle } from './tree/sparkle';
import { Tree } from './tree/tree';
import { gestures } from './ui/pointer';

const STAR = 2.75; // hauteur de l'étoile
const SWING = -0.4; // l'œil tourne un peu en remontant : on sent la profondeur

/** Petite mémoire de l'onglet, muette si le navigateur la refuse. */
const recall = (key: string) => {
  try {
    return sessionStorage.getItem(key) ?? '';
  } catch {
    return '';
  }
};
const remember = (key: string, value: string) => {
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Navigation privée : tant pis.
  }
};
const losses = () => Number(recall('sapin-pannes')) || 0;

/** La scène : elle dessine, écoute les gestes et suit l'histoire. */
export class Stage {
  readonly renderer: T.WebGLRenderer;
  readonly camera = new T.PerspectiveCamera(34, 1, 0.05, 120);
  readonly orbit = new Orbit(this.camera);
  readonly pipe: Pipeline;
  readonly story = new Story();
  readonly crack = new Crack();
  readonly flakes = new Flakes(560);
  sparkle!: Sparkle;
  tree!: Tree;
  world!: World;
  lueurs!: Lueurs;
  parts: T.Scene[][] = [];
  quality: Quality = LEVELS[PROBE]!;
  level = PROBE;
  /** Taille imposée pour les captures ; sinon, celle de la fenêtre. */
  size: [number, number] | null = null;
  auto = true;
  limit = 64;
  time = 0;
  fall = 0;
  /** Monte de 0 à 1 quand plus rien ne bouge : la neige se met à scintiller. */
  private still = 0;
  private last = 0;
  private wave = 0;
  private watch = new Watch();
  private calm = matchMedia('(prefers-reduced-motion: reduce)');
  private phone = matchMedia('(pointer: coarse)').matches;
  /** Dernière fois que quelqu'un a touché la page. */
  private touched = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    this.renderer.outputColorSpace = T.LinearSRGBColorSpace;
    this.renderer.toneMapping = T.NoToneMapping;
    this.pipe = new Pipeline(this.renderer);
    // Un téléphone à court de mémoire peut reprendre la puce : on repart plus léger, là où le visiteur en était.
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      remember('sapin-pannes', String(losses() + 1));
      if (get('phase') === 'allume') remember('sapin-allume', 'oui');
    });
    canvas.addEventListener('webglcontextrestored', () => location.reload());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) setTimeout(() => this.renderer.getContext().isContextLost() && location.reload(), 2000);
    });
  }

  async load(onProgress: (part: number) => void) {
    this.tree = await Tree.load('/models/sapin.bin', { needles: 118_000, mirrorNeedles: 41_000, shadow: 2048 }, onProgress);
    this.tree.bakeShadow(this.renderer, 2048);
    this.sparkle = new Sparkle(this.tree.file.bulbs);
    const big = Math.min(4096, this.renderer.capabilities.maxTextureSize);
    this.world = new World(this.renderer, forest(this.renderer, this.tree, big), Math.min(3072, big));
    // Le vrai sapin d'abord : ce qu'il cache n'est pas calculé.
    // La première tranche contient tout ce qui a une profondeur : les flocons et la brume s'y mesurent.
    this.parts = [[this.tree.real, this.world.back], [this.world.under, this.tree.mirror, this.world.ice]];
    this.lueurs = new Lueurs(this.canvas, this.camera, this.world.pattern);
    Object.assign(this.orbit, opening(this.aspect));
    this.resize();
    this.choose(Math.max(0, Math.min(levelFor(this.measure(5)), 4 - 2 * losses())));
    // Un premier tracé à blanc : la fissure ne doit pas hésiter quand le doigt se pose.
    this.crack.aim(0, 3, 7);
    this.crack.draw(this.renderer, this.camera, this.pipe.depth, this.pipe.outW, this.pipe.outH, 0, 0.5, 0.5, [0.5, 1]);
    await this.rhythm();
    addEventListener('resize', () => {
      if (get('phase') === 'arrivee') this.orbit.glide(opening(this.aspect), 1);
      else if (get('phase') === 'ouverture') Object.assign(this.orbit, opening(this.aspect));
      this.resize();
    });
    this.listen();
  }

  /**
   * Rythme de l'écran, mesuré avant le premier mouvement : un téléphone économe plafonne à 30 images par seconde.
   * On remontre l'image déjà prête à chaque battement : sans rien de neuf à afficher, certains navigateurs ralentissent d'eux-mêmes.
   */
  private async rhythm() {
    if (document.hidden) return;
    const gaps: number[] = [];
    await new Promise<void>((done) => {
      const end = setTimeout(done, 500);
      let last = 0;
      const tick = (now: number) => {
        if (last) gaps.push(now - last);
        last = now;
        this.show();
        if (gaps.length < 8) requestAnimationFrame(tick);
        else {
          clearTimeout(end);
          done();
        }
      };
      requestAnimationFrame(tick);
    });
    if (gaps.length > 3) this.watch.start(gaps.sort((a, b) => a - b)[gaps.length >> 1]!);
  }

  get aspect() {
    const [w, h] = this.size ?? [innerWidth, innerHeight];
    return w / h;
  }

  resize() {
    const [w, h] = this.size ?? [innerWidth, innerHeight];
    const k = this.size ? 1 : densityFor(this.quality, w, h, devicePixelRatio);
    const [W, H] = [Math.round(w * k), Math.round(h * k)];
    this.pipe.resize(W, H, partFor(this.quality.inner, W * H), partFor(this.quality.outer, W * H));
  }

  choose(level: number) {
    if (level === this.level) return;
    this.level = level;
    this.quality = LEVELS[level]!;
    this.resize();
  }

  /** Pendant la seconde de silence, rien ne bouge : on remesure la puce sans que cela se voie, avant le grand moment. */
  private tune() {
    if (get('phase') !== 'silence' || document.hidden) return;
    let ms = 0;
    this.pipe.aside(() => (ms = this.measure(4)));
    this.choose(levelFor(ms, this.level));
    this.draw(false);
    this.pipe.glow(this.camera);
    this.show();
  }

  /** Met à jour l'œil, des deux côtés de la glace. */
  aim() {
    U.uEye.value.copy(this.camera.position);
    M.uEye.value.copy(this.camera.position).setY(-this.camera.position.y);
  }

  /** Temps d'une image de rotation, en millisecondes : on attend que la puce ait vraiment fini. */
  measure(n: number) {
    const gl = this.renderer.getContext();
    const px = new Uint8Array(4);
    const run = (k: number) => {
      for (let i = 0; i < k; i++) {
        this.orbit.update(0, this.aspect);
        this.aim();
        this.draw(true);
        this.pipe.glow(this.camera);
        this.show();
      }
      this.renderer.setRenderTarget(null);
      gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
    };
    run(3);
    const t = performance.now();
    run(n);
    return (performance.now() - t) / n;
  }

  /** Dessine la scène entière, d'un coup. */
  draw(moving: boolean) {
    this.tree.detail(moving ? this.quality.detail : 1);
    this.pipe.accumulate(this.parts, this.camera, moving);
  }

  /** On découvre d'abord le reflet qui brille sous la glace, puis l'œil remonte vers le vrai sapin, éteint. */
  private arrive() {
    const { orbit } = this;
    const angle = orbit.angle;
    Object.assign(orbit, reveal(this.aspect), { angle: angle + SWING });
    this.pipe.restart();
    orbit.glide({ ...opening(this.aspect), angle }, 6.5, 1.4);
    set('phase', 'arrivee');
  }

  start() {
    this.last = performance.now();
    // Une minute sans panne : la puce tient, on oublie les précédentes.
    setTimeout(() => remember('sapin-pannes', ''), 60_000);
    if (recall('sapin-allume')) {
      remember('sapin-allume', '');
      this.story.resume();
      Object.assign(this.orbit, FRAMES.rest);
    } else if (this.calm.matches) set('phase', 'ouverture');
    else this.arrive();
    const loop = (now: number) => {
      if (this.auto) this.step(now);
      requestAnimationFrame(loop);
    };
    requestAnimationFrame(loop);
  }

  step(now: number) {
    const gap = now - this.last;
    // Sur un téléphone, 60 images par seconde suffisent, et 30 quand plus personne ne touche l'écran.
    const asleep = this.phone && now - this.touched > 10_000 && this.pipe.samples >= this.limit;
    if (this.phone && gap < (asleep ? 30 : 10)) return;
    const dt = Math.min(0.05, gap / 1000);
    this.last = now;
    this.time += dt;
    const relit = this.story.update(dt);
    this.fall += dt * this.story.snow * (this.calm.matches ? 0.35 : 1);
    this.wave = (this.wave + dt / 3.4) % 1;
    const moving = this.orbit.update(dt, this.aspect);
    if (get('phase') === 'arrivee' && !this.orbit.gliding) set('phase', 'ouverture');
    set('pres', this.orbit.zoom > 1.2);
    this.aim();
    // Avant de dessiner : un changement de taille efface l'écran.
    this.choose(this.watch.tick(gap, moving, this.level));
    let fresh = false;
    if (moving) {
      this.draw(true);
      fresh = true;
    } else if (this.pipe.samples < this.limit) {
      if (this.quality.slices) {
        this.tree.detail(1);
        fresh = this.pipe.advance(this.parts, this.camera);
      } else {
        this.draw(false);
        fresh = true;
      }
      fresh &&= this.pipe.samples < 8 || this.pipe.samples % 8 === 0;
    } else if (!asleep) this.watch.learn(gap);
    this.still = moving ? 0 : Math.min(1, this.still + dt * 0.7);
    this.light();
    if (fresh || relit) this.pipe.glow(this.camera);
    this.lueurs.update(dt);
    this.show();
  }

  /** Reporte l'histoire sur la lumière. */
  private light() {
    const { lit, composite } = this.pipe;
    lit.uFront.value = this.story.front;
    lit.uSpark.value = this.story.spark;
    lit.uBelow.value.set(-9, this.story.depth);
    composite.uniforms.uGlow!.value = 1 + this.story.flash * 1.1 + 0.05 * Math.sin(this.time * 0.9);
    composite.uniforms.uStill!.value = this.still;
  }

  show() {
    const { pipe, renderer, camera, story } = this;
    pipe.show(this.time, camera);
    const spot = this.spot();
    const calling = get('phase') === 'ouverture';
    if (calling) this.crack.invite(spot.x, spot.z);
    this.crack.answer(story.since, this.world.pattern);
    this.crack.draw(renderer, camera, pipe.depth, pipe.outW, pipe.outH, this.time, story.grow, story.gold, [this.wave, calling ? 1 : 0]);
    this.sparkle.draw(renderer, camera, pipe.depth, pipe.outW, pipe.outH, this.time, story.front, story.depth, story.spark);
    this.flakes.material.uniforms.uFall!.value = this.fall;
    this.flakes.draw(renderer, camera, pipe.depth, pipe.outW, pipe.outH, story.front, this.orbit.angle);
    // Après les flocons : une lumière brille au travers.
    this.lueurs.draw(renderer, pipe.depth, pipe.outW, pipe.outH);
  }

  /** Point du lac où l'on voit l'étoile du reflet : c'est là qu'on invite à poser le doigt. */
  private spot() {
    const e = this.camera.position;
    const k = STAR / (e.y + STAR);
    return { x: e.x * k, z: e.z * k };
  }

  /** Point du lac sous le doigt, ou rien si l'on vise le ciel, le sapin ou la berge. */
  private touch(x: number, y: number) {
    const b = this.canvas.getBoundingClientRect();
    const ray = new T.Vector3(((x - b.left) / b.width) * 2 - 1, 1 - ((y - b.top) / b.height) * 2, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
    if (ray.y > -0.02) return null;
    const p = ray.multiplyScalar(-this.camera.position.y / ray.y).add(this.camera.position);
    const r = Math.hypot(p.x, p.z);
    return r > 1.9 && r < 11.5 ? { x: p.x, z: p.z } : null;
  }

  private listen() {
    const { orbit, story } = this;
    for (const sign of ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const) addEventListener(sign, () => (this.touched = performance.now()), { passive: true });
    /** Le vœu que l'appui a trouvé, et si cet appui vient du clavier. */
    let aimed: Wish | null = null;
    let keys = false;
    for (const sign of ['pointerdown', 'keydown'] as const) this.canvas.addEventListener(sign, () => (keys = sign === 'keydown'));
    gestures(this.canvas, {
      press: (x, y) => {
        story.touch();
        // Un geste pendant l'arrivée : on ne le fait pas attendre.
        if (get('phase') === 'arrivee') orbit.glide(opening(this.aspect), 1.4);
        const on = this.touch(x, y);
        // Un vœu sous le doigt : on va le lire, on ne rejoue pas l'allumage. Au clavier, on n'a rien pour viser : ce sera le plus proche.
        aimed = this.lueurs.pick(x, y, keys && !story.ready ? Infinity : undefined);
        if (!story.ready || aimed || (!on && get('phase') !== 'ouverture' && get('phase') !== 'arrivee')) return;
        const p = on ?? this.spot();
        this.crack.aim(p.x, p.z, Math.floor(performance.now()));
        story.press();
      },
      release: () => {
        story.release();
        // Appui bref ou long, peu importe : l'histoire apprend à garder le doigt posé.
        if (aimed) set('voeu', aimed);
      },
      cancel: () => story.release(true),
      turn: (dx, dy) => {
        story.touch();
        if (get('phase') === 'appel') return;
        orbit.push(dx * 2.6, dy * 2.2);
      },
      hold: (active) => orbit.hold(active),
      zoom: (k) => {
        story.touch();
        if (get('phase') !== 'appel') orbit.zoomBy(k);
      },
    });
    on('seul', (alone) => {
      const p = this.spot();
      if (alone) this.crack.aim(p.x, p.z, 7);
    });
    // Un vœu va descendre : si l'on était tout près du sapin, on recule pour le voir.
    on('confie', (wish) => wish && orbit.zoomBy(0));
    on('phase', (phase) => {
      if (phase === 'silence') setTimeout(() => this.tune(), 600);
      // Une fois l'étoile allumée, on s'approche doucement.
      if (phase === 'allume') orbit.glide(FRAMES.rest, this.calm.matches ? 0 : 5);
    });
  }
}
