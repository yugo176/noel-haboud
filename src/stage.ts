import * as T from 'three';
import { Pipeline } from './render/pipeline';
import { densityFor, LEVELS, levelFor, partFor, PROBE, Watch, type Quality } from './render/quality';
import { cross, M, U } from './render/shared';
import type { Attente } from './attente/attente';
import { LAP } from './audio/score';
import { Aurora } from './scene/aurora';
import { Flakes } from './scene/flakes';
import { Lueurs } from './scene/lueurs';
import { FRAMES, opening, Orbit, reveal } from './scene/orbit';
import { forest } from './scene/panorama';
import { Meteor } from './scene/meteor';
import { WishStars } from './scene/wishStars';
import { World } from './scene/world';
import type { Gift } from './gift';
import { get, on, set, type Wish } from './state';
import { Crack } from './story/crack';
import { Story } from './story/story';
import { Hang } from './tree/hang';
import { PALETTES } from './tree/palettes';
import { Powder } from './tree/powder';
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
  readonly powder = new Powder();
  readonly wishStars: WishStars;
  readonly aurora: Aurora;
  readonly meteor: Meteor;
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
  private drifting = false;
  private last = 0;
  private wave = 0;
  private watch = new Watch();
  private calm = matchMedia('(prefers-reduced-motion: reduce)');
  private phone = matchMedia('(pointer: coarse)').matches;
  /** Dernière fois que quelqu'un a touché la page. */
  private touched = 0;
  private palette = PALETTES[0]!;
  /** Pendant une photo, les boules qui attendent sous la glace ne se montrent pas. */
  private posing = false;
  /** Un appui sur un vœu : on attend de savoir si le doigt reste posé. */
  private late = 0;

  constructor(readonly canvas: HTMLCanvasElement) {
    this.renderer = new T.WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
    this.renderer.autoClear = false;
    this.renderer.outputColorSpace = T.LinearSRGBColorSpace;
    this.renderer.toneMapping = T.NoToneMapping;
    this.pipe = new Pipeline(this.renderer);
    this.wishStars = new WishStars(canvas, this.camera);
    this.aurora = new Aurora(this.pipe.lit);
    this.meteor = new Meteor(this.camera);
    // Un téléphone à court de mémoire peut reprendre la puce : on repart plus léger, là où le visiteur en était.
    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      remember('sapin-pannes', String(losses() + 1));
      if (get('phase') === 'allume') remember('sapin-allume', JSON.stringify([get('palette'), this.hang.hung]));
    });
    canvas.addEventListener('webglcontextrestored', () => location.reload());
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) setTimeout(() => this.renderer.getContext().isContextLost() && location.reload(), 2000);
    });
  }

  /** Prépare tout par petites tranches, pour que l'animation d'attente reste fluide. report : avancement, de 0 à 1. */
  async load(wait: Attente, report: (part: number) => void) {
    /** Une étape qui va d'une part à l'autre de l'avancement. */
    const span = (from: number, to: number) => async (part: number) => {
      await wait.breathe(this.renderer);
      report(from + (to - from) * part);
    };
    this.tree = await Tree.load('/models/sapin.bin', { needles: 118_000, mirrorNeedles: 41_000, shadow: 2048 }, (part) => report(0.1 + part * 0.4));
    await wait.shown();
    // Les programmes de la puce se préparent côte à côte pendant que la forêt se dessine. Les attendre un à un figerait tout.
    const { shadow, bare, real, mirror } = this.tree;
    this.sparkle = new Sparkle(this.tree.file.bulbs);
    const first = this.compile(shadow, bare);
    const later = this.compile(real, mirror, this.pipe.programs, this.sparkle.scene, this.crack.scene, this.flakes.scene, this.powder.programs, this.aurora.programs, this.meteor.scene, this.wishStars.scene);
    await first;
    this.tree.bakeShadow(this.renderer, 2048);
    await span(0.5, 0.52)(1);
    const big = Math.min(4096, this.renderer.capabilities.maxTextureSize);
    const layers = await forest(this.renderer, this.tree, big, span(0.52, 0.76));
    this.world = await World.create(this.renderer, layers, Math.min(3072, big), span(0.76, 0.86));
    this.hang = new Hang(this.tree.baubles, this.tree.file, PALETTES[0]!, this.world.pattern, this.pipe);
    this.hang.onShake = (hook, snow, push) => this.powder.shake(hook, snow, push);
    // Le vrai sapin d'abord : ce qu'il cache n'est pas calculé.
    // La première tranche contient tout ce qui a une profondeur : les flocons et la brume s'y mesurent.
    this.parts = [[this.tree.real, this.world.back], [this.world.under, this.tree.mirror, this.world.ice]];
    this.lueurs = new Lueurs(this.canvas, this.camera, this.world.pattern);
    this.wishStars.origin = (id) => this.lueurs.place(id);
    Object.assign(this.orbit, opening(this.aspect));
    this.resize();
    await Promise.all([later, this.compile(this.world.back, this.world.under, this.world.ice, this.hang.scene, this.lueurs.scene)]);
    await this.warm(span(0.86, 1));
    report(1);
    let ms = 0;
    await wait.quiet(() => (ms = this.measure(5)));
    this.choose(Math.max(0, Math.min(levelFor(ms), 4 - 2 * losses())));
    // Un premier tracé à blanc : la fissure ne doit pas hésiter quand le doigt se pose.
    this.crack.aim(0, 3, 7);
    this.crack.draw(this.renderer, this.camera, this.pipe.depth, this.pipe.outW, this.pipe.outH, 0, 0.5, 0.5, [0.5, 1]);
    await this.rhythm();
    addEventListener('resize', () => {
      if (this.posing) return; // la photo garde son format, même si le clavier du téléphone s'ouvre
      if (get('phase') === 'arrivee') this.orbit.glide(opening(this.aspect), 1);
      else if (get('phase') === 'ouverture') Object.assign(this.orbit, opening(this.aspect));
      this.resize();
    });
    on('palette', (i) => this.story.change(() => this.dress(i)));
    on('dessous', (under) => {
      if (+under === this.story.side || get('passage') || get('phase') !== 'allume') return;
      if (under) this.aurora.face(this.orbit.angle);
      this.orbit.embark(under ? FRAMES.other : FRAMES.rest, under ? 1 : -1);
      this.story.leave(this.calm.matches);
    });
    this.listen();
  }

  private compile(...scenes: T.Scene[]) {
    return Promise.all(scenes.map((s) => this.renderer.compileAsync(s, this.camera)));
  }

  /** Dessine une fois chaque chose, sans la montrer : la vraie première image n'aura plus rien à attendre. */
  private async warm(breathe: (part: number) => Promise<void>) {
    this.orbit.update(0, this.aspect);
    this.aim();
    const { pipe, camera, renderer } = this;
    const alone = (scene: T.Scene, mesh: T.Object3D) => () => {
      const seen = scene.children.map((m) => m.visible);
      scene.children.forEach((m) => (m.visible = m === mesh));
      renderer.setRenderTarget(pipe.probe);
      renderer.render(scene, camera);
      scene.children.forEach((m, i) => (m.visible = seen[i]!));
    };
    const steps = this.parts.flat().flatMap((scene) => scene.children.map((mesh) => alone(scene, mesh)));
    steps.push(() => this.draw(true), () => this.draw(false), () => pipe.glow(camera), () => this.show());
    for (const [i, step] of steps.entries()) {
      step();
      await breathe((i + 1) / steps.length);
    }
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

  /** Quelqu'un a décoré ce sapin pour le visiteur : ses boules y sont déjà, d'abord sous la glace. */
  receive({ balls, from }: Gift) {
    this.hang.restore(balls);
    this.pipe.renew();
    set('boules', this.hang.mine.size);
    set('offert', from);
  }

  /**
   * Une photo du sapin, redessinée à part, au format demandé. La scène ne semble pas bouger : son image du moment reste posée dessus.
   * each reçoit la photo à mesure qu'elle se révèle, et la part accomplie, de 0 à 1.
   */
  async photo(w: number, h: number, each: (picture: HTMLCanvasElement, part: number) => void) {
    const breath = () => new Promise((done) => (document.hidden ? setTimeout(done) : requestAnimationFrame(done)));
    // Une boule encore en l'air a le temps d'arriver, et de nouvelles couleurs celui de s'allumer.
    for (let i = 0; i < 400 && !(this.hang.still && !this.story.recoloring && !this.orbit.gliding); i++) await breath();
    const { canvas, orbit, pipe } = this;
    const still = document.createElement('canvas');
    Object.assign(still, { className: 'instant', width: canvas.width, height: canvas.height });
    this.show();
    still.getContext('2d')!.drawImage(canvas, 0, 0);
    canvas.after(still);
    const { size, auto } = this;
    this.auto = false;
    this.posing = true;
    const back = orbit.pose(FRAMES.postcard);
    const expose = async (passes: number, seen?: (part: number) => void) => {
      this.resize();
      pipe.restart();
      for (let i = 1; i <= passes; i++) {
        orbit.update(0, this.aspect);
        this.aim();
        this.draw(false);
        if (i % 3 && i < passes) continue;
        pipe.glow(this.camera);
        this.show();
        seen?.(i / passes);
        await breath();
      }
    };
    try {
      this.size = [w, h];
      await expose(48, (part) => each(canvas, part));
    } finally {
      this.posing = false;
      this.size = size;
      back();
      await expose(12);
      still.remove();
      this.last = performance.now();
      this.auto = auto;
    }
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

  /** Prévenue quand l'œil traverse la glace. */
  onCross: () => void = () => {};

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
    if (get('passage')) this.onCross();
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
    const kept = recall('sapin-allume');
    if (kept) {
      remember('sapin-allume', '');
      this.recover(kept);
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

  /** Le téléphone avait repris la puce : on rend au visiteur ses couleurs et ses boules. */
  private recover(kept: string) {
    try {
      const [palette, balls] = JSON.parse(kept) as [number, Gift['balls']];
      set('palette', palette);
      this.hang.restore(balls);
      set('boules', this.hang.mine.size);
    } catch {
      // Mémoire abîmée : le sapin de tout le monde fera l'affaire.
    }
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
    set('tour', this.orbit.touring);
    set('pres', this.orbit.zoom > 1.2);
    this.aim();
    this.wishStars.update(dt, this.story.side, this.story.back);
    this.aurora.update(dt, !!this.story.side && !get('passage'), this.calm.matches);
    this.meteor.update(dt, !!this.story.side && !get('passage') && !this.calm.matches, !get('voeu') && !get('pres') && !this.posing);
    this.drifting = moving;
    this.hang.update(dt, get('outil') === 'decorer' && get('phase') === 'allume', this.camera, this.pipe, moving);
    const rests = get('phase') === 'allume' && !this.story.side && !get('passage') && !this.posing && !this.calm.matches && this.hang.still;
    this.powder.update(dt, rests ? () => this.hang.branch(this.camera) : null);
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
    this.powder.bend(camera);
    if (this.posing) U.uBends.value = 0;
    pipe.aim(camera);
    const c = pipe.composite.uniforms;
    [c.uAurora!.value, c.uSky!.value] = this.aurora.draw(renderer, pipe.outW, pipe.outH, this.drifting);
    pipe.show(this.time, camera);
    const spot = this.spot();
    const calling = get('phase') === 'ouverture';
    if (calling) this.crack.invite(spot.x, spot.z);
    this.crack.answer(story.since, this.world.pattern);
    this.crack.draw(renderer, camera, pipe.depth, pipe.outW, pipe.outH, this.time, story.grow, story.gold, [this.wave, calling ? 1 : 0]);
    this.meteor.draw(renderer, pipe.depth, pipe.outW, pipe.outH);
    this.wishStars.draw(renderer, pipe.depth, pipe.outW, pipe.outH, story.open);
    this.sparkle.draw(renderer, camera, pipe.depth, pipe.outW, pipe.outH, this.time, story.front, story.depth, story.spark);
    if (!this.posing) {
      this.powder.draw(renderer, camera, pipe);
      this.hang.draw(renderer, camera, pipe, this.time);
    }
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
    if (get('phase') !== 'allume' || get('passage')) return;
    const { camera, hang, pipe } = this;
    const b = this.canvas.getBoundingClientRect();
    const px = ((x - b.left) / b.width) * 2 - 1;
    const py = 1 - ((y - b.top) / b.height) * 2;
    const reach = (this.phone ? 34 : 22) / b.height;
    const taken = hang.mineAt(px, py, camera, reach);
    if (taken === null) {
      const chosen = hang.waitingAt(px, py, camera, reach) ?? undefined;
      return this.give(chosen ? hang.near(camera) : this.onTree(px, py) ? hang.near(camera, px, py) : null, chosen);
    }
    this.orbit.settle();
    hang.drop(taken, camera, pipe);
    set('seul', false);
    set('boules', hang.mine.size);
  }

  /** Accroche une boule de plus, si une place l'attend. chosen : celle que le doigt a choisie sous la glace. */
  private give(slot: number | null, chosen?: Parameters<Hang['hang']>[3]) {
    if (slot === null || get('passage')) return;
    this.orbit.settle(); // on décore : le sapin ne se dérobe pas sous le doigt
    this.hang.hang(slot, this.camera, this.calm.matches, chosen);
    set('seul', false);
    set('boules', this.hang.mine.size);
  }

  /** Le point visé est-il sur le sapin ? On le regarde dans le plan du tronc. */
  private onTree(x: number, y: number) {
    const e = this.camera.position;
    const d = new T.Vector3(x, y, 0.5).unproject(this.camera).sub(e);
    const far = Math.hypot(e.x, e.z);
    const k = -(far * far) / Math.min(d.x * e.x + d.z * e.z, -1e-6);
    const p = d.multiplyScalar(k).add(e);
    // Vues de haut, les branches basses qui viennent vers nous passent devant la neige.
    const low = 0.12 - Math.max(0, e.y - 0.12) / (far - 1);
    return p.y > low && p.y < 2.8 && Math.hypot(p.x, p.z) < 1.02 * (1 - Math.max(0, p.y) / 2.8) + 0.12;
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
        aimed = null;
        story.touch();
        // Un geste pendant l'arrivée : on ne le fait pas attendre.
        if (get('phase') === 'arrivee') orbit.glide(opening(this.aspect), 1.4);
        // Le sapin s'allumait seul : ce geste-là est celui du visiteur.
        if (get('phase') === 'appel') return story.press();
        const on = this.touch(x, y);
        // Un vœu sous le doigt : on va le lire. Au clavier, on n'a rien pour viser : ce sera le plus proche.
        const reach = keys && !story.ready ? Infinity : undefined;
        aimed = get('passage') ? null : (this.lueurs.pick(x, y, reach) ?? this.wishStars.pick(x, y, reach));
        if (!story.ready || (!on && get('phase') !== 'ouverture' && get('phase') !== 'arrivee')) return;
        const go = () => {
          aimed = null;
          const p = on ?? this.spot();
          this.crack.aim(p.x, p.z, Math.floor(performance.now()));
          story.press();
        };
        // Tant que l'allumage peut se rejouer, un appui long le rejoue, même sur un vœu.
        if (aimed) this.late = window.setTimeout(go, 360);
        else go();
      },
      release: (tap, x, y) => {
        clearTimeout(this.late);
        story.release();
        if (get('passage')) return;
        if (keys && get('outil') === 'decorer') return this.give(this.hang.near(this.camera));
        if (aimed) set('voeu', aimed);
        else if (tap) this.tap(x, y);
      },
      cancel: () => {
        clearTimeout(this.late);
        story.release(true);
      },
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
    // On lit un vœu : le sapin s'arrête de tourner.
    on('voeu', (wish) => wish && orbit.settle());
    on('phase', (phase) => {
      if (phase === 'silence') setTimeout(() => this.tune(), 600);
      // Une fois l'étoile allumée, on s'approche doucement.
      if (phase === 'allume') orbit.glide(FRAMES.rest, this.calm.matches ? 0 : 5);
      // On en fait le tour pendant qu'il s'allume, puis la main est au visiteur.
      if (phase === 'montee' && !this.calm.matches) {
        orbit.tour(LAP);
        set('tour', true);
      } else if (phase !== 'allume') orbit.settle();
    });
  }
}
