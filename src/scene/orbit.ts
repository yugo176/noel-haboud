import * as T from 'three';

/** Caméra qui tourne autour du sapin, avec de l'inertie et des limites douces. */
export class Orbit {
  angle = -0.45;
  height = 0.8;
  zoom = 1;
  /** Hauteur visée et champ, pour les cadrages de l'histoire. */
  target = 0.905;
  tall = 2.2;
  wide = 1.24;
  fov = 34;
  /** De quel côté de la glace on se tient, et de combien l'image a basculé, en radians. */
  side = 0;
  roll = 0;
  private spin = 0;
  private lift = 0;
  private wantZoom = 1;
  private drag = false;
  private last = '';
  /** Traversée de la glace : cadrages de départ et d'arrivée, sens du demi-tour. */
  private dive: { from: Frame; to: Frame; way: number } | null = null;
  /** Tour d'honneur : part de la durée écoulée, part du tour accomplie, vitesse en radians par seconde. */
  private lap: { t: number; time: number; done: number; speed: number } | null = null;
  /** Pendant ce tour, l'œil monte un peu et se rapproche, puis revient : de 0 à 1. */
  private swell = 0;
  private path: { from: Required<Frame>; to: Partial<Frame>; t: number; time: number } | null = null;

  constructor(readonly camera: T.PerspectiveCamera) {}

  push(dx: number, dy: number) {
    if (this.dive) return;
    this.lap = null; // le sapin suit la main, tout de suite
    this.spin = dx;
    this.lift = dy;
  }

  /** Fait une fois le tour du sapin, et s'arrête exactement d'où l'on est parti. */
  tour(time: number) {
    this.lap = { t: 0, time, done: 0, speed: 0 };
  }

  /** Interrompt ce tour sans à-coup : l'élan retombe de lui-même. */
  settle() {
    if (!this.lap) return;
    this.spin = -this.lap.speed / 60;
    this.lap = null;
  }

  /** Vrai jusqu'aux derniers centimètres : l'œil glisse encore, mais on peut déjà parler. */
  get touring() {
    return !!this.lap && this.lap.t < 0.95;
  }

  private circle(dt: number) {
    const p = this.lap;
    if (!p) {
      this.swell = this.swell < 1e-4 ? 0 : this.swell * Math.exp(-dt * 2.4);
      return;
    }
    p.t = Math.min(1, p.t + dt / p.time);
    const done = lapped(p.t);
    const step = (done - p.done) * Math.PI * 2;
    this.angle += step; // dans le sens de l'arrivée
    p.speed = dt > 0 ? step / dt : p.speed;
    p.done = done;
    this.swell = Math.sin(Math.PI * p.t) ** 2;
    if (p.t >= 1) this.lap = null;
  }

  hold(active: boolean) {
    this.drag = active;
  }

  /** Glisse vers un autre cadrage, sans à-coup. */
  glide(to: Partial<Frame>, time: number, wait = 0) {
    const { target, tall, wide, height, angle } = this;
    this.path = { from: { target, tall, wide, height, angle }, to: { ...to }, t: time > 0 ? -wait / time : 0, time };
    if (time <= 0) this.follow(1);
  }

  /** Prend la pose pour une photo. Renvoie de quoi revenir là où l'on était. */
  pose(frame: Frame): () => void {
    const { target, tall, wide, height, angle, zoom, wantZoom, spin, lift, path, swell } = this;
    Object.assign(this, frame, { zoom: 1, wantZoom: 1, spin: 0, lift: 0, path: null, swell: 0 });
    return () => Object.assign(this, { target, tall, wide, height, angle, zoom, wantZoom, spin, lift, path, swell });
  }

  /** Se prépare à passer de l'autre côté : l'œil descendra au ras de la glace, puis la traversera en faisant un demi-tour. */
  embark(to: Frame, way: number) {
    const { target, tall, wide, height } = this;
    this.path = this.lap = null;
    this.spin = this.lift = 0;
    this.wantZoom = 1;
    this.dive = { from: { target, tall, wide, height }, to, way };
  }

  /** k : part de la traversée accomplie. La glace est franchie à la moitié, là où l'on va le plus vite. */
  cross(k: number) {
    const d = this.dive;
    if (!d) return;
    const near = Math.abs(Math.cos(Math.PI * k));
    const [here, far] = [k < 0.5 ? d.from : d.to, 1 - near * near];
    this.height = Math.max(0.004, here.height * near);
    this.target = here.target * near;
    // On s'approche en plongeant. Sur un écran en hauteur, les deux sapins couchés ont besoin de plus de place.
    this.tall = here.tall + ((this.camera.aspect < 0.85 ? 3 : 2.1) - here.tall) * far;
    this.wide = here.wide;
    this.roll = d.way * Math.PI * Math.min(k, 1 - k);
    if (k >= 1) {
      Object.assign(this, d.to, { roll: 0 });
      this.dive = null;
    }
  }

  get gliding() {
    return !!this.path;
  }

  private follow(dt: number) {
    const p = this.path;
    if (!p) return;
    p.t = p.time > 0 ? Math.min(1, p.t + dt / p.time) : 1;
    if (p.t <= 0) return;
    const k = p.t * p.t * p.t * (p.t * (p.t * 6 - 15) + 10);
    for (const key of Object.keys(p.to) as (keyof Frame)[]) this[key] = p.from[key] + (p.to[key]! - p.from[key]) * k;
    if (p.t >= 1) this.path = null;
  }

  zoomBy(k: number) {
    if (this.dive) return; // la glace ne se traverse qu'en regardant droit devant
    this.wantZoom = Math.max(1, Math.min(3.4, this.wantZoom * k));
  }

  /** Avance d'une image. Renvoie vrai tant que la caméra bouge. */
  update(dt: number, aspect: number): boolean {
    this.follow(dt);
    this.circle(dt);
    // Le visiteur prend la main : on lui laisse ce qu'il touche.
    if (this.lift && this.path) delete this.path.to.height;
    if (this.spin && this.path) delete this.path.to.angle;
    this.angle -= this.side ? -this.spin : this.spin;
    if (!this.dive) this.height = Math.max(0.22, Math.min(2.3, this.height + this.lift));
    if (this.drag) {
      this.spin = 0;
      this.lift = 0;
    } else {
      const k = Math.exp(-dt * 4.2);
      this.spin *= k;
      this.lift *= k;
      if (Math.abs(this.spin) < 2e-5) this.spin = 0;
      if (Math.abs(this.lift) < 2e-5) this.lift = 0;
    }
    this.zoom += (this.wantZoom - this.zoom) * (1 - Math.exp(-dt * 7));
    if (Math.abs(this.wantZoom - this.zoom) < 5e-4) this.zoom = this.wantZoom;
    this.apply(aspect);
    const now = this.camera.matrixWorld.elements.map((x) => x.toFixed(5)).join() + this.camera.projectionMatrix.elements[0]!.toFixed(5);
    const moving = now !== this.last;
    this.last = now;
    return moving;
  }

  apply(aspect: number) {
    // On décrit ce qui doit être visible ; la distance s'en déduit, puis le champ si le lac devient trop petit.
    const half = Math.tan((this.fov * Math.PI) / 360);
    const need = Math.max(this.tall / half, this.wide / (half * aspect));
    const far = Math.min(need, 11.4);
    const d = (far / this.zoom) * (1 - 0.045 * this.swell);
    const aim = this.target + (1.35 - this.target) * (1 - 1 / this.zoom) + 0.07 * this.swell; // l'étoile garde de l'air au-dessus d'elle
    const c = this.camera;
    c.fov = (Math.atan((half * need) / far) * 360) / Math.PI;
    c.aspect = aspect;
    c.near = 0.05;
    c.far = 120;
    c.updateProjectionMatrix();
    // Un demi-tour échange aussi la gauche et la droite : l'autre côté se regarde comme dans un miroir.
    if (this.side) {
      c.projectionMatrix.elements[0]! *= -1;
      c.projectionMatrixInverse.elements[0]! *= -1;
    }
    c.position.set(Math.sin(this.angle) * d, this.height + 0.3 * this.swell, Math.cos(this.angle) * d);
    c.lookAt(0, aim, 0);
    if (this.roll) c.rotateZ(this.roll);
    c.updateMatrixWorld();
  }
}

/** Allure du tour : on s'élance sur un quart du temps, on file, et l'on freine sur le dernier tiers. t et résultat de 0 à 1. */
function lapped(t: number) {
  const [up, down] = [0.25, 0.35];
  const ramp = (x: number) => x ** 3 - x ** 4 / 2;
  const whole = 1 - (up + down) / 2;
  if (t < up) return (up * ramp(t / up)) / whole;
  if (t > 1 - down) return 1 - (down * ramp((1 - t) / down)) / whole;
  return (t - up / 2) / whole;
}

/** Cadrages de la page : hauteur visée, puis demi-hauteur et demi-largeur à montrer, en mètres. */
export interface Frame {
  target: number;
  tall: number;
  wide: number;
  height: number;
  angle?: number;
}

export const FRAMES = {
  /** Le reflet seul, qui brille sous la glace : la toute première image. */
  reveal: { target: -1.62, tall: 1.78, wide: 0.9, height: 0.62 },
  revealHigh: { target: -1.3, tall: 2.35, wide: 1.0, height: 0.66 },
  /** Le sapin éteint et tout son reflet. */
  opening: { target: -0.05, tall: 3.2, wide: 1.32, height: 0.9 },
  /** La même chose sur un écran en hauteur : le ciel reste libre pour le titre. */
  openingHigh: { target: 0.2, tall: 3.62, wide: 1.32, height: 0.95 },
  /** Le sapin seul, posé sur la glace. */
  tree: { target: 0.905, tall: 2.2, wide: 1.24, height: 0.8 },
  /** Le sapin allumé, avec un bon morceau de son reflet : la vue de repos. */
  rest: { target: 0.62, tall: 2.5, wide: 1.26, height: 0.92 },
  /** La carte postale : tout le sapin, et assez de glace pour y écrire. */
  postcard: { target: 0.86, tall: 2.24, wide: 1.26, height: 0.86 },
  /** De l'autre côté : le sapin vert, et beaucoup de ciel. */
  other: { target: 1.02, tall: 2.84, wide: 1.32, height: 0.84 },
};

/** Cadrage d'ouverture selon la forme de l'écran. */
export const opening = (aspect: number): Frame => (aspect < 0.85 ? FRAMES.openingHigh : FRAMES.opening);
export const reveal = (aspect: number): Frame => (aspect < 0.85 ? FRAMES.revealHigh : FRAMES.reveal);
