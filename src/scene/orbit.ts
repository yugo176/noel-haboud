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
  private spin = 0;
  private lift = 0;
  private wantZoom = 1;
  private drag = false;
  private last = '';
  private path: { from: Required<Frame>; to: Partial<Frame>; t: number; time: number } | null = null;

  constructor(readonly camera: T.PerspectiveCamera) {}

  push(dx: number, dy: number) {
    this.spin = dx;
    this.lift = dy;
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
    this.wantZoom = Math.max(1, Math.min(3.4, this.wantZoom * k));
  }

  /** Avance d'une image. Renvoie vrai tant que la caméra bouge. */
  update(dt: number, aspect: number): boolean {
    this.follow(dt);
    // Le visiteur prend la main : on lui laisse ce qu'il touche.
    if (this.lift && this.path) delete this.path.to.height;
    if (this.spin && this.path) delete this.path.to.angle;
    this.angle -= this.spin;
    this.height = Math.max(0.22, Math.min(2.3, this.height + this.lift));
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
    const d = far / this.zoom;
    const aim = this.target + (1.35 - this.target) * (1 - 1 / this.zoom);
    const c = this.camera;
    c.fov = (Math.atan((half * need) / far) * 360) / Math.PI;
    c.aspect = aspect;
    c.near = 0.05;
    c.far = 120;
    c.updateProjectionMatrix();
    c.position.set(Math.sin(this.angle) * d, this.height, Math.cos(this.angle) * d);
    c.lookAt(0, aim, 0);
    c.updateMatrixWorld();
  }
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
};

/** Cadrage d'ouverture selon la forme de l'écran. */
export const opening = (aspect: number): Frame => (aspect < 0.85 ? FRAMES.openingHigh : FRAMES.opening);
export const reveal = (aspect: number): Frame => (aspect < 0.85 ? FRAMES.revealHigh : FRAMES.reveal);
