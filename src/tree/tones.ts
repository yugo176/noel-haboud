import * as T from 'three';
import { BOX } from '../render/glsl';

const D = [32, 34, 32] as const;
const REACH = 0.34;
/** Plus grande valeur que la texture sait garder. */
export const TONE_MAX = 9;

/** Couleur de la lumière en chaque point du sapin, quand les ampoules n'ont pas toutes la même : celle des plus proches domine. */
export function toneVolume(bulbs: Float32Array, tones: T.Vector3[]): T.Data3DTexture {
  const [nx, ny, nz] = D;
  const sum = new Float32Array(nx * ny * nz * 4);
  const cell = [0, 1, 2].map((k) => BOX.size[k]! / D[k]!);
  for (let b = 0; b < bulbs.length / 3; b++) {
    const c = [bulbs[b * 3]!, bulbs[b * 3 + 1]!, bulbs[b * 3 + 2]!];
    const tone = tones[b % tones.length]!;
    const lo = c.map((v, k) => Math.max(0, Math.floor((v - REACH - BOX.lo[k]!) / cell[k]!)));
    const hi = c.map((v, k) => Math.min(D[k]! - 1, Math.ceil((v + REACH - BOX.lo[k]!) / cell[k]!)));
    for (let z = lo[2]!; z <= hi[2]!; z++)
      for (let y = lo[1]!; y <= hi[1]!; y++)
        for (let x = lo[0]!; x <= hi[0]!; x++) {
          const q = (c[0]! - (BOX.lo[0] + (x + 0.5) * cell[0]!)) ** 2 + (c[1]! - (BOX.lo[1] + (y + 0.5) * cell[1]!)) ** 2 + (c[2]! - (BOX.lo[2] + (z + 0.5) * cell[2]!)) ** 2;
          if (q > REACH * REACH) continue;
          const w = (1 - q / (REACH * REACH)) ** 2 / (q + 0.003);
          const o = (x + nx * (y + ny * z)) * 4;
          sum[o]! += w * tone.x;
          sum[o + 1]! += w * tone.y;
          sum[o + 2]! += w * tone.z;
          sum[o + 3]! += w;
        }
  }
  const data = new Uint8Array(sum.length);
  for (let i = 0; i < sum.length; i += 4) for (let k = 0; k < 3; k++) data[i + k] = Math.min(255, Math.round(((sum[i + 3] ? sum[i + k]! / sum[i + 3]! : 1) / TONE_MAX) * 255));
  const t = new T.Data3DTexture(data, nx, ny, nz);
  t.format = T.RGBAFormat;
  t.minFilter = t.magFilter = T.LinearFilter;
  t.needsUpdate = true;
  return t;
}
