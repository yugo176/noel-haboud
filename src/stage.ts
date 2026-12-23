import * as T from 'three';
import { Pipeline } from './render/pipeline';
import { densityFor, LEVELS, levelFor, partFor, PROBE, Watch, type Quality } from './render/quality';
import { cross, M, U } from './render/shared';
import { Flakes } from './scene/flakes';
import { Lueurs } from './scene/lueurs';
import { FRAMES, opening, Orbit, reveal } from './scene/orbit';
import { forest } from './scene/panorama';
import { WishStars } from './scene/wishStars';
import { World } from './scene/world';
import { get, on, set } from './state';
import { Crack } from './story/crack';
import { Story } from './story/story';
import { Hang } from './tree/hang';
import { PALETTES } from './tree/palettes';
import { toneVolume } from './tree/tones';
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
  readonly wishStars: WishStars;
  sparkle!: Sparkle;
  hang!: Hang;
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
  private palette = PALETTES[0]!;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    this.renderer.outputColorSpace = T.LinearSRGBColorSpace;
    this.renderer.toneMapping = T.NoToneMapping;
    this.pipe = new Pipeline(this.renderer);
    this.wishStars = new WishStars(canvas, this.camera);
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
    this.hang = new Hang(this.tree.baubles, this.tree.file, PALETTES[0]!, this.world.pattern, this.pipe);
    // Le vrai sapin d'abord : ce qu'il cache n'est pas calculé.
    // La première tranche contient tout ce qui a une profondeur : les flocons et la brume s'y mesurent.
    this.parts = [[this.tree.real, this.world.back], [this.world.under, this.tree.mirror, this.world.ice]];
    this.lueurs = new Lueurs(this.canvas, this.camera, this.world.pattern);
    this.wishStars.origin = (id) => this.lueurs.place(id);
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
    on('palette', (i) => this.story.change(() => this.dress(i)));
    on('dessous', (under) => {
      if (+under === this.story.side || get('passage') || get('phase') !== 'allume') return;
      this.orbit.embark(under ? FRAMES.other : FRAMES.rest, under ? 1 : -1);
      this.story.leave(this.calm.matches);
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

  /** Passe d'un monde à l'autre : ce qui était sous la glace est maintenant au-dessus. */
  turnOver(side: number, open = 0) {
    const flip = side !== this.orbit.side;
    if (!flip && open === U.uOpen.value) return;
    cross(side, open);
    this.world.turn(side, open);
    if (!flip) return;
    this.tree.turn(side);
    this.orbit.side = side;
    this.pipe.turnOver();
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
    this.orbit.cross(get('passage') ? this.story.turn : 1);
    this.turnOver(this.story.side, this.story.open);
    this.fall += dt * this.story.snow * (this.calm.matches ? 0.35 : 1);
    this.wave = (this.wave + dt / 3.4) % 1;
    const moving = this.orbit.update(dt, this.aspect);
    if (get('phase') === 'arrivee' && !this.orbit.gliding) set('phase', 'ouverture');
    set('pres', this.orbit.zoom > 1.2);
    this.aim();
    this.wishStars.update(dt, this.story.side, this.story.back);
    this.hang.update(dt, get('outil') === 'decorer' && get('phase') === 'allume', this.camera, this.pipe, moving);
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
    const seen = this.story.veil ? (1 - this.story.veil).toFixed(3) : '';
    if (this.canvas.style.opacity !== seen) this.canvas.style.opacity = seen;
  }

  show() {
    const { pipe, renderer, camera, story } = this;
    pipe.show(this.time, camera);
    const spot = this.spot();
    const calling = get('phase') === 'ouverture';
    if (calling) this.crack.invite(spot.x, spot.z);
    this.crack.answer(story.since, this.world.pattern);
    this.crack.draw(renderer, camera, pipe.depth, pipe.outW, pipe.outH, this.time, story.grow, story.gold, [this.wave, calling ? 1 : 0]);
    this.lueurs.draw(renderer, pipe.depth, pipe.outW, pipe.outH);
    this.wishStars.draw(renderer, pipe.depth, pipe.outW, pipe.outH, story.open);
    this.sparkle.draw(renderer, camera, pipe.depth, pipe.outW, pipe.outH, this.time, story.front, story.depth, story.spark);
    this.hang.draw(renderer, camera, pipe, this.time);
    this.flakes.material.uniforms.uFall!.value = this.fall;
    this.flakes.draw(renderer, camera, pipe.depth, pipe.outW, pipe.outH, story.front, this.orbit.angle);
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

  /** Habille le sapin d'une palette : ses boules, celles du visiteur, et la lumière des ampoules. */
  private dress(i: number) {
    const p = PALETTES[i] ?? PALETTES[0]!;
    if (p === this.palette) return;
    this.palette = p;
    this.tree.baubles.dress(p);
    this.hang.dress(p);
    const warm = U.uWarm.value;
    if (p.mixed) {
      p.mixed.forEach(([r, g, b], k) => U.uTones.value[k]!.set(r / warm.r, g / warm.g, b / warm.b));
      U.uHue.value ??= toneVolume(this.tree.file.bulbs, U.uTones.value);
    }
    U.uMix.value = p.mixed ? 1 : 0;
    this.pipe.lit.uTint.value.set(...p.light);
    U.uTone.value.set(...p.glow);
    this.pipe.renew();
  }

  /** Le doigt a touché l'image sans glisser, et le sapin est allumé : une branche reçoit une boule, une boule du visiteur retourne au lac. */
  private tap(x: number, y: number) {
    if (get('phase') !== 'allume') return;
    const { camera, hang, pipe } = this;
    const b = this.canvas.getBoundingClientRect();
    const px = ((x - b.left) / b.width) * 2 - 1;
    const py = 1 - ((y - b.top) / b.height) * 2;
    const reach = (this.phone ? 34 : 22) / b.height;
    const taken = hang.mineAt(px, py, camera, reach);
    if (taken !== null) hang.drop(taken, camera, pipe);
    else {
      const chosen = hang.waitingAt(px, py, camera, reach) ?? undefined;
      const slot = chosen ? hang.near(camera) : this.onTree(px, py) ? hang.near(camera, px, py) : null;
      if (slot === null) return;
      hang.hang(slot, camera, this.calm.matches, chosen);
    }
    set('seul', false);
    set('boules', hang.mine.size);
  }

  /** Le point visé est-il sur le sapin ? On le regarde dans le plan du tronc. */
  private onTree(x: number, y: number) {
    const e = this.camera.position;
    const d = new T.Vector3(x, y, 0.5).unproject(this.camera).sub(e);
    const far = Math.hypot(e.x, e.z);
    const k = -(far * far) / Math.min(d.x * e.x + d.z * e.z, -1e-6);
    const p = d.multiplyScalar(k).add(e);
    return p.y > 0.12 && p.y < 2.8 && Math.hypot(p.x, p.z) < 1.02 * (1 - p.y / 2.8) + 0.1;
  }

  private listen() {
    const { orbit, story } = this;
    for (const sign of ['pointerdown', 'pointermove', 'keydown', 'wheel'] as const) addEventListener(sign, () => (this.touched = performance.now()), { passive: true });
    gestures(this.canvas, {
      press: (x, y) => {
        story.touch();
        // Un geste pendant l'arrivée : on ne le fait pas attendre.
        if (get('phase') === 'arrivee') orbit.glide(opening(this.aspect), 1.4);
        const on = this.touch(x, y);
        // Un vœu sous le doigt : on va le lire, on ne rejoue pas l'allumage.
        if (!story.ready || this.lueurs.pick(x, y) || (!on && get('phase') !== 'ouverture' && get('phase') !== 'arrivee')) return;
        const p = on ?? this.spot();
        this.crack.aim(p.x, p.z, Math.floor(performance.now()));
        story.press();
      },
      release: (tap, x, y) => {
        story.release();
        // Au clavier, on n'a rien pour viser : c'est le vœu le plus proche qui s'ouvre.
        const reach = tap ? undefined : Infinity;
        const wish = (tap || this.canvas.matches(':focus-visible')) && (this.lueurs.pick(x, y, reach) ?? this.wishStars.pick(x, y, reach));
        if (wish) set('voeu', wish);
        else if (tap) this.tap(x, y);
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
