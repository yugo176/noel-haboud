// Volume de densité du feuillage : sert à la lumière, à la neige et au tri des aiguilles cachées.

export class Volume {
  constructor(lo, hi, cell) {
    this.lo = lo;
    this.cell = cell;
    this.n = lo.map((v, k) => Math.ceil((hi[k] - v) / cell));
    this.d = new Float32Array(this.n[0] * this.n[1] * this.n[2]);
  }

  index(x, y, z) {
    const i = Math.floor((x - this.lo[0]) / this.cell);
    const j = Math.floor((y - this.lo[1]) / this.cell);
    const k = Math.floor((z - this.lo[2]) / this.cell);
    if (i < 0 || j < 0 || k < 0 || i >= this.n[0] || j >= this.n[1] || k >= this.n[2]) return -1;
    return i + this.n[0] * (j + this.n[1] * k);
  }

  add(x, y, z, v) {
    const i = this.index(x, y, z);
    if (i >= 0) this.d[i] += v;
  }

  at(x, y, z) {
    const i = this.index(x, y, z);
    return i < 0 ? 0 : this.d[i];
  }

  /** Part de lumière qui passe depuis (x, y, z) dans la direction (dx, dy, dz). */
  pass(x, y, z, dx, dy, dz, start, end, step = this.cell) {
    const { lo, cell, n, d } = this;
    const [nx, ny, nz] = n;
    let sum = 0;
    for (let t = start; t < end; t += step) {
      const i = Math.floor((x + dx * t - lo[0]) / cell);
      const j = Math.floor((y + dy * t - lo[1]) / cell);
      const k = Math.floor((z + dz * t - lo[2]) / cell);
      if (i < 0 || j < 0 || k < 0 || i >= nx || j >= ny || k >= nz) {
        // Sorti par le haut ou les côtés : plus rien ne bloque. Par le bas, on continue.
        if (j < 0 || j >= ny || (i < 0 && dx <= 0) || (i >= nx && dx >= 0) || (k < 0 && dz <= 0) || (k >= nz && dz >= 0)) break;
        continue;
      }
      sum += d[i + nx * (j + ny * k)] * step;
      if (sum > 7) return 0;
    }
    return Math.exp(-sum);
  }

  /** Flou gaussien séparable, rayons en mètres. */
  blur(sx, sy, sz) {
    const [nx, ny, nz] = this.n;
    const run = (count, stride, others, sigma) => {
      const s = sigma / this.cell;
      if (s < 0.3) return;
      const r = Math.ceil(s * 2.6);
      const w = [];
      let tot = 0;
      for (let i = -r; i <= r; i++) tot += w[w.push(Math.exp((-i * i) / (2 * s * s))) - 1];
      const line = new Float32Array(count);
      for (const o of others()) {
        let any = false;
        for (let i = 0; i < count; i++) if ((line[i] = this.d[o + i * stride])) any = true;
        if (!any) continue;
        for (let i = 0; i < count; i++) {
          let v = 0;
          for (let k = -r; k <= r; k++) {
            const q = i + k;
            if (q >= 0 && q < count) v += line[q] * w[k + r];
          }
          this.d[o + i * stride] = v / tot;
        }
      }
    };
    run(nx, 1, function* () { for (let k = 0; k < nz; k++) for (let j = 0; j < ny; j++) yield nx * (j + ny * k); }, sx);
    run(ny, nx, function* () { for (let k = 0; k < nz; k++) for (let i = 0; i < nx; i++) yield i + nx * ny * k; }, sy);
    run(nz, nx * ny, function* () { for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) yield i + nx * j; }, sz);
    return this;
  }
}

/** Surface d'un volume à un seuil donné (méthode « surface nets ») : maillage lisse et fermé. */
export function surface(vol, iso) {
  const [nx, ny, nz] = vol.n;
  const { d, lo, cell } = vol;
  const id = new Int32Array(d.length).fill(-1);
  const pos = [];
  const idx = [];
  const at = (i, j, k) => i + nx * (j + ny * k);
  const corner = [0, 1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];
  const edges = [[0, 1], [2, 3], [4, 5], [6, 7], [0, 2], [1, 3], [4, 6], [5, 7], [0, 4], [1, 5], [2, 6], [3, 7]];
  for (let k = 0; k < nz - 1; k++) for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
    const o = at(i, j, k);
    let mask = 0;
    for (let c = 0; c < 8; c++) if (d[o + corner[c]] > iso) mask |= 1 << c;
    if (mask === 0 || mask === 255) continue;
    let x = 0, y = 0, z = 0, n = 0;
    for (const [a, b] of edges) {
      const ia = (mask >> a) & 1, ib = (mask >> b) & 1;
      if (ia === ib) continue;
      const va = d[o + corner[a]], vb = d[o + corner[b]];
      const t = (iso - va) / (vb - va);
      const p = (c, bit) => (c >> bit) & 1;
      x += p(a, 0) + (p(b, 0) - p(a, 0)) * t;
      y += p(a, 1) + (p(b, 1) - p(a, 1)) * t;
      z += p(a, 2) + (p(b, 2) - p(a, 2)) * t;
      n++;
    }
    id[o] = pos.length / 3;
    pos.push(lo[0] + (i + 0.5 + x / n) * cell, lo[1] + (j + 0.5 + y / n) * cell, lo[2] + (k + 0.5 + z / n) * cell);
  }
  const quad = (a, b, c, e, flip) => {
    if (a < 0 || b < 0 || c < 0 || e < 0) return;
    if (flip) idx.push(a, c, b, a, e, c);
    else idx.push(a, b, c, a, c, e);
  };
  for (let k = 1; k < nz - 1; k++) for (let j = 1; j < ny - 1; j++) for (let i = 1; i < nx - 1; i++) {
    const o = at(i, j, k);
    const v = d[o] > iso;
    if (v !== d[o + 1] > iso) quad(id[o - nx - nx * ny], id[o - nx * ny], id[o], id[o - nx], !v);
    if (v !== d[o + nx] > iso) quad(id[o - 1 - nx * ny], id[o - 1], id[o], id[o - nx * ny], !v);
    if (v !== d[o + nx * ny] > iso) quad(id[o - 1 - nx], id[o - nx], id[o], id[o - 1], !v);
  }
  return { pos: new Float32Array(pos), idx: new Uint32Array(idx) };
}

/** Pente du volume, orientée vers l'extérieur : donne la normale de la surface. */
export function gradient(vol, x, y, z, e = vol.cell) {
  const s = (a, b, c) => {
    // Lecture lissée entre les huit cellules voisines.
    const u = (a - vol.lo[0]) / vol.cell - 0.5, v = (b - vol.lo[1]) / vol.cell - 0.5, w = (c - vol.lo[2]) / vol.cell - 0.5;
    const i = Math.floor(u), j = Math.floor(v), k = Math.floor(w);
    const [nx, ny, nz] = vol.n;
    if (i < 0 || j < 0 || k < 0 || i >= nx - 1 || j >= ny - 1 || k >= nz - 1) return 0;
    const fu = u - i, fv = v - j, fw = w - k;
    const o = i + nx * (j + ny * k);
    const g = (q) => {
      const a0 = vol.d[q] + (vol.d[q + 1] - vol.d[q]) * fu;
      const a1 = vol.d[q + nx] + (vol.d[q + nx + 1] - vol.d[q + nx]) * fu;
      return a0 + (a1 - a0) * fv;
    };
    const z0 = g(o), z1 = g(o + nx * ny);
    return z0 + (z1 - z0) * fw;
  };
  const gx = s(x - e, y, z) - s(x + e, y, z);
  const gy = s(x, y - e, z) - s(x, y + e, z);
  const gz = s(x, y, z - e) - s(x, y, z + e);
  const l = Math.hypot(gx, gy, gz) || 1;
  return [gx / l, gy / l, gz / l];
}
