import * as T from 'three';
import { BOX } from '../render/glsl';
import type { TreeFile } from './data';

const D = [64, 96, 64] as const;
const REACH = 0.34;

/** Densité du feuillage, en gros : sert à faire de l'ombre à la lumière des ampoules. */
function density(tree: TreeFile, count: number): Float32Array {
  const [nx, ny, nz] = D;
  const d = new Float32Array(nx * ny * nz);
  const cell = (BOX.size[0] / nx) * (BOX.size[1] / ny) * (BOX.size[2] / nz);
  const scale = tree.quant.size / 65535;
  const total = tree.needleMisc.length / 5;
  const gain = total / count;
  for (let i = 0; i < count; i++) {
    const l = (tree.needleMisc[i * 5]! / 255) * 0.09;
    const p = [0, 1, 2].map((k) => Math.floor(((tree.quant.lo[k]! + tree.needlePos[i * 3 + k]! * scale - BOX.lo[k]!) / BOX.size[k]!) * D[k]!));
    if (p[0]! < 0 || p[1]! < 0 || p[2]! < 0 || p[0]! >= nx || p[1]! >= ny || p[2]! >= nz) continue;
    d[p[0]! + nx * (p[1]! + ny * p[2]!)]! += (0.42 * l * l * tree.width * gain) / cell;
  }
  return d;
}

/** Léger lissage : efface la trame des cellules, visible de près sur la neige. */
function blur(F: Float32Array) {
  const [nx, ny, nz] = D;
  const n = nx * ny * nz;
  const steps = [1, nx, nx * ny];
  const line = new Float32Array(F.length);
  for (const s of steps) {
    line.set(F);
    for (let i = s; i < n - s; i++) for (let k = 0; k < 4; k++) F[i * 4 + k] = 0.5 * line[i * 4 + k]! + 0.25 * (line[(i - s) * 4 + k]! + line[(i + s) * 4 + k]!);
  }
}

/** Lumière chaude de toutes les ampoules, avec sa direction moyenne, dans une texture 3D. */
export function lightVolume(tree: TreeFile, bulbs: Float32Array, needles: number): T.Data3DTexture {
  const [nx, ny, nz] = D;
  const dens = density(tree, needles);
  const F = new Float32Array(nx * ny * nz * 4);
  const cell = [0, 1, 2].map((k) => BOX.size[k]! / D[k]!);
  const at = (x: number, y: number, z: number) => {
    const i = Math.floor((x - BOX.lo[0]) / cell[0]!);
    const j = Math.floor((y - BOX.lo[1]) / cell[1]!);
    const k = Math.floor((z - BOX.lo[2]) / cell[2]!);
    return i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz ? 0 : dens[i + nx * (j + ny * k)]!;
  };
  for (let b = 0; b < bulbs.length; b += 3) {
    const c = [bulbs[b]!, bulbs[b + 1]!, bulbs[b + 2]!];
    const lo = c.map((v, k) => Math.max(0, Math.floor((v - REACH - BOX.lo[k]!) / cell[k]!)));
    const hi = c.map((v, k) => Math.min(D[k]! - 1, Math.ceil((v + REACH - BOX.lo[k]!) / cell[k]!)));
    for (let z = lo[2]!; z <= hi[2]!; z++)
      for (let y = lo[1]!; y <= hi[1]!; y++)
        for (let x = lo[0]!; x <= hi[0]!; x++) {
          const dx = c[0]! - (BOX.lo[0] + (x + 0.5) * cell[0]!);
          const dy = c[1]! - (BOX.lo[1] + (y + 0.5) * cell[1]!);
          const dz = c[2]! - (BOX.lo[2] + (z + 0.5) * cell[2]!);
          const q = dx * dx + dy * dy + dz * dz;
          if (q > REACH * REACH) continue;
          const l = Math.sqrt(q) + 1e-4;
          let sum = 0;
          for (let s = 0.05; s < l - 0.03; s += 0.045) sum += at(c[0]! - (dx * s) / l, c[1]! - (dy * s) / l, c[2]! - (dz * s) / l) * 0.045;
          const f = 1 - q / (REACH * REACH);
          const w = ((f * f) / (q + 0.0016)) * Math.exp(-0.75 * sum);
          const o = (x + nx * (y + ny * z)) * 4;
          F[o]! += w;
          F[o + 1]! += (w * dx) / l;
          F[o + 2]! += (w * dy) / l;
          F[o + 3]! += (w * dz) / l;
        }
  }
  blur(F);
  blur(F);
  const half = new Uint16Array(F.length);
  for (let i = 0; i < F.length; i++) if (F[i] !== 0) half[i] = T.DataUtils.toHalfFloat(F[i]!);
  const t = new T.Data3DTexture(half, nx, ny, nz);
  t.format = T.RGBAFormat;
  t.type = T.HalfFloatType;
  t.minFilter = t.magFilter = T.LinearFilter;
  t.unpackAlignment = 1;
  t.needsUpdate = true;
  return t;
}
