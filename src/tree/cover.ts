import type { TreeFile } from './data';

const CELL = 0.05;
const N = 50; // cases en largeur et en profondeur
const H = 60; // cases en hauteur

/** Ce qui peut cacher une boule : les aiguilles et la neige du sapin, comptées dans des cases de cinq centimètres. */
export class Cover {
  /** Épaisseur de matière par mètre, vue de n'importe quel côté. */
  private grid = new Float32Array(N * H * N);

  constructor({ needlePos, needleMisc, snowPos, quant }: TreeFile) {
    const scale = quant.size / 65535;
    const add = (list: Uint16Array, i: number, area: number) => {
      const at = this.cell(quant.lo[0] + list[i * 3]! * scale, quant.lo[1] + list[i * 3 + 1]! * scale, quant.lo[2] + list[i * 3 + 2]! * scale);
      if (at >= 0) this.grid[at] = this.grid[at]! + area / CELL ** 3;
    };
    const total = needleMisc.length / 5;
    for (let i = 0; i < total; i++) add(needlePos, i, (needleMisc[i * 5]! / 255) * 0.09 * 0.0016 * 0.78);
    const points = snowPos.length / 3;
    for (let i = 0; i < points; i++) add(snowPos, i, 1 / points); // toute la neige fait environ quatre mètres carrés
  }

  private cell(x: number, y: number, z: number) {
    const i = Math.floor(x / CELL + N / 2);
    const j = Math.floor(y / CELL);
    const k = Math.floor(z / CELL + N / 2);
    return i < 0 || j < 0 || k < 0 || i >= N || j >= H || k >= N ? -1 : (j * N + k) * N + i;
  }

  /** Part de lumière qui passe entre une boule et l'œil : 1, on la voit entière. */
  seen(x: number, y: number, z: number, r: number, eye: { x: number; y: number; z: number }): number {
    let [dx, dy, dz] = [eye.x - x, eye.y - y, eye.z - z];
    const d = Math.hypot(dx, dy, dz);
    dx /= d;
    dy /= d;
    dz /= d;
    const flat = Math.hypot(dx, dz);
    let sum = 0;
    // Quatre rayons autour du centre : une branche fine peut cacher le milieu et laisser voir le reste.
    for (let q = 0; q < 4; q++) {
      const [a, b] = [(q & 1 ? 1 : -1) * r * 0.5, (q & 2 ? 1 : -1) * r * 0.5];
      const ox = x + (dz / flat) * a;
      const oz = z - (dx / flat) * a;
      let thick = 0;
      for (let t = r + CELL * 0.6; t < 1.3; t += CELL * 0.7) {
        const at = this.cell(ox + dx * t, y + b + dy * t, oz + dz * t);
        if (at >= 0) thick += this.grid[at]! * CELL * 0.7;
      }
      sum += Math.exp(-thick);
    }
    return sum / 4;
  }
}
