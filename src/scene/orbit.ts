import * as T from 'three';

/** Caméra qui tourne autour du sapin, avec de l'inertie et des limites douces. */
export class Orbit {
  angle = 0.5;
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

  constructor(readonly camera: T.PerspectiveCamera) {}

  push(dx: number, dy: number) {
    this.spin = dx;
    this.lift = dy;
  }

  hold(active: boolean) {
    this.drag = active;
  }

  zoomBy(k: number) {
    this.wantZoom = Math.max(1, Math.min(3.4, this.wantZoom * k));
  }

  /** Avance d'une image. Renvoie vrai tant que la caméra bouge. */
  update(dt: number, aspect: number): boolean {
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
export const FRAMES = {
  /** Le sapin éteint et tout son reflet. */
  opening: { target: -0.05, tall: 3.2, wide: 1.32, height: 0.9 },
  /** Le sapin seul, posé sur la glace. */
  tree: { target: 0.905, tall: 2.2, wide: 1.24, height: 0.8 },
};
