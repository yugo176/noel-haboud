// Fabrique le sapin de la page à partir des vraies branches de Poly Haven.
//   node tools/tree/build.mjs
// Un seul tronc, des branches rangées par étages, une neige épaisse posée dessus,
// puis les points d'accroche des ampoules et des boules.
import { ground } from '../../src/scene/ground.ts';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { MeshoptSimplifier, MeshoptEncoder } from 'meshoptimizer';
import { loadVariant } from './library.mjs';
import { Volume, surface, gradient } from './volume.mjs';

const T0 = Date.now();
const log = (...a) => console.log(((Date.now() - T0) / 1000).toFixed(1).padStart(5) + ' s ', ...a);
const OUT = new URL('../../public/models/', import.meta.url);

export const P = {
  height: 2.66,
  budget: 118_000,
  snowTris: 84_000,
  snowDepth: 0.050,
  seed: 1224,
};
for (const a of process.argv.slice(2)) {
  const [k, v] = a.split('=');
  if (k in P) P[k] = Number(v);
}

/* ---------- outils ---------- */
let state = P.seed;
const rnd = () => {
  state = (state + 0x6d2b79f5) | 0;
  let t = Math.imul(state ^ (state >>> 15), 1 | state);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (x, a = 0, b = 1) => Math.max(a, Math.min(b, x));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a)); return t * t * (3 - 2 * t); };
const keys = (list, t) => {
  for (let i = 1; i < list.length; i++) if (t <= list[i][0]) return lerp(list[i - 1][1], list[i][1], (t - list[i - 1][0]) / (list[i][0] - list[i - 1][0]));
  return list[list.length - 1][1];
};
const hash = (x, y, z) => { const s = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return s - Math.floor(s); };
const noise = (x, y, z) => {
  const i = Math.floor(x), j = Math.floor(y), k = Math.floor(z);
  const f = (t) => t * t * (3 - 2 * t);
  const u = f(x - i), v = f(y - j), w = f(z - k);
  const n = (a, b, c) => hash(i + a, j + b, k + c);
  return lerp(
    lerp(lerp(n(0, 0, 0), n(1, 0, 0), u), lerp(n(0, 1, 0), n(1, 1, 0), u), v),
    lerp(lerp(n(0, 0, 1), n(1, 0, 1), u), lerp(n(0, 1, 1), n(1, 1, 1), u), v), w);
};
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const len = (a) => Math.hypot(a[0], a[1], a[2]);
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => { const l = len(a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };

/* ---------- bibliothèque de branches ---------- */
const units = [];
for (const letter of ['a', 'c']) {
  for (const u of loadVariant(letter).units) {
    if (u.kind !== 'main' || u.needles.length < 160) continue;
    const o = u.wood[0].p;
    const e = u.wood[u.wood.length - 1].p;
    const az = Math.atan2(e[2] - o[2], e[0] - o[0]);
    const c = Math.cos(az), s = Math.sin(az);
    const pos = (p) => { const [x, y, z] = sub(p, o); return [x * c + z * s, y, z * c - x * s]; };
    const vec = (v) => [v[0] * c + v[2] * s, v[1], v[2] * c - v[0] * s];
    const needles = u.needles.map((n) => ({ b: pos(n.base), t: pos(n.tip), s: vec(n.side) }));
    const reach = needles.map((n) => n.t[0]).sort((a, b) => a - b)[Math.floor(needles.length * 0.985)];
    const end = pos(e);
    units.push({
      needles, reach,
      pitch: Math.atan2(end[1], end[0]),
      tubes: [u.wood, ...u.stems].map((rings, i) => ({ main: i === 0, rings: rings.map((r) => ({ p: pos(r.p), r: r.r })) })),
      used: 0,
    });
  }
}
log('branches disponibles', units.length);

/* ---------- disposition des étages ---------- */
const slots = [];
const Y0 = 0.27, Y1 = P.height - 0.24;
for (let y = Y0, k = 0; y < Y1; k++) {
  const t = (y - Y0) / (Y1 - Y0);
  const gap = lerp(0.140, 0.080, t);
  const n = Math.round(keys([[0, 12], [0.35, 10], [0.7, 7], [1, 5]], t));
  const turn = k * 2.39996 + rnd() * 0.3;
  for (let i = 0; i < n; i++) {
    const yy = y + (rnd() - 0.5) * gap * 0.75;
    const tt = clamp((yy - Y0) / (Y1 - Y0));
    slots.push({
      y: yy,
      az: turn + ((i + (rnd() - 0.5) * 0.42) * Math.PI * 2) / n,
      reach: (0.98 * Math.pow(1 - tt, 0.98) + 0.085) * (i % 4 === 3 ? 0.72 : 1) * lerp(0.93, 1.06, rnd()) * lerp(1, 0.80, smooth(0.66, 0.95, tt)),
      pitch: (keys([[0, -9], [0.12, -4], [0.35, 3], [0.6, 12], [0.82, 26], [1, 50]], tt) + (rnd() - 0.5) * 9) * (Math.PI / 180),
      roll: (rnd() - 0.5) * 0.3,
    });
  }
  y += gap;
}

/** Garde seulement le bout d'une branche : la cime a de petits rameaux, avec des aiguilles de taille normale. */
const tip = (u, want) => {
  const cut = u.reach - want;
  if (cut <= 0.03) return u;
  const main = u.tubes[0].rings;
  let i = main.findIndex((r) => r.p[0] > cut);
  if (i < 1) i = i < 0 ? main.length - 1 : 1;
  const a = main[i - 1], b = main[i];
  const f = clamp((cut - a.p[0]) / (b.p[0] - a.p[0] || 1));
  const o = [0, 1, 2].map((k) => lerp(a.p[k], b.p[k], f));
  const near = (p) => p[0] > cut && Math.abs(p[2] - o[2]) < (p[0] - cut) * 0.75 + 0.03;
  const move = (r) => ({ p: sub(r.p, o), r: r.r });
  const end = sub(main[main.length - 1].p, o);
  return {
    pitch: Math.atan2(end[1], end[0]),
    needles: u.needles.filter((n) => near(n.b)).map((n) => ({ b: sub(n.b, o), t: sub(n.t, o), s: n.s })),
    tubes: [
      { main: true, rings: [{ p: [0, 0, 0], r: lerp(a.r, b.r, f) }, ...main.slice(i).map(move)] },
      ...u.tubes.slice(1).filter((t) => near(t.rings[0].p)).map((t) => ({ main: false, rings: t.rings.map(move) })),
    ],
  };
};

/* ---------- pose des branches ---------- */
const needles = []; // base, direction, longueur, côté, branche
const tubes = [];
const branches = [];
slots.forEach((slot, id) => {
  const ideal = 0.48;
  const best = units
    .map((u) => ({ u, s: slot.reach / u.reach }))
    .map((c) => ({ ...c, cost: Math.abs(Math.log(c.s / ideal)) + c.u.used * 0.16 + rnd() * 0.1 }))
    .sort((a, b) => a.cost - b.cost)[0];
  best.u.used++;
  const small = best.s < 0.42;
  const s = small ? lerp(0.40, 0.47, rnd()) : Math.min(best.s, 0.62);
  const u = small ? tip(best.u, slot.reach / s) : best.u;
  const mir = rnd() < 0.5 ? -1 : 1;
  const dp = slot.pitch - u.pitch;
  const cp = Math.cos(dp), sp = Math.sin(dp), cr = Math.cos(slot.roll), sr = Math.sin(slot.roll), ca = Math.cos(slot.az), sa = Math.sin(slot.az);
  const rot = ([x, y, z0]) => {
    const z1 = z0 * mir;
    const y1 = y * cr - z1 * sr, z = y * sr + z1 * cr;
    const x2 = x * cp - y1 * sp, y2 = x * sp + y1 * cp;
    return [x2 * ca - z * sa, y2, x2 * sa + z * ca];
  };
  const put = (p) => { const q = rot(p); return [q[0] * s, q[1] * s + slot.y, q[2] * s]; };
  const first = needles.length;
  const alive = [], dead = [], twigs = [];
  const nearest = (list, p) => list.reduce((m, q) => Math.min(m, (q[0] - p[0]) ** 2 + (q[1] - p[1]) ** 2 + (q[2] - p[2]) ** 2), 9);
  const lost = (p) => dead.length > 0 && nearest(dead, p) < nearest(alive, p);
  const laid = u.tubes.map((t) => ({ main: t.main, rings: t.rings.map((r) => ({ p: put(r.p), r: r.r * s })) }));
  laid.sort((a, b) => b.main - a.main || Math.hypot(a.rings[0].p[0], a.rings[0].p[2]) - Math.hypot(b.rings[0].p[0], b.rings[0].p[2]));
  for (const { main, rings } of laid) {
    // Près de la cime, on coupe ce qui dépasse du cône. En bas, ce qui passe sous la neige.
    let end = !main && lost(rings[0].p) ? 0 : rings.findIndex(({ p }) => p[1] < ground(p[0], p[2]) - 0.004 || (p[1] > 1.5 && Math.hypot(p[0], p[2]) > 0.06 + 0.46 * (P.height - p[1])));
    if (end < 0) end = rings.length;
    rings.forEach(({ p }, i) => (i < end ? alive : dead).push(p));
    if (end > 1) twigs.push({ main, branch: id, rings: rings.slice(0, end) });
  }
  tubes.push(...twigs);
  for (const n of u.needles) {
    const b = put(n.b), t = put(n.t);
    // Ce qui passe sous la neige de l'îlot n'existe pas : sinon des bouts en ressortent, sans branche.
    if ((b[1] + t[1]) / 2 < ground((b[0] + t[0]) / 2, (b[2] + t[2]) / 2) + 0.012) continue;
    // Près de la cime, rien ne dépasse du cône : la pointe reste fine.
    if (Math.hypot(t[0], t[2]) > 0.075 + 0.46 * (P.height - t[1]) + 0.05 * rnd() && t[1] > 1.5) continue;
    if (lost(b)) continue;
    const d = sub(t, b);
    const l = len(d);
    needles.push({ b, d: [d[0] / l, d[1] / l, d[2] / l], l, side: unit(rot(n.s)), branch: id });
  }
  branches.push({ ...slot, first, count: needles.length - first });
});

// Flèche : une pousse bien droite pour porter l'étoile.
{
  const y0 = P.height - 0.34, y1 = P.height + 0.03;
  tubes.push({ main: true, branch: -1, rings: [0, 0.35, 0.7, 1].map((t) => ({ p: [0, lerp(y0, y1, t), 0], r: lerp(0.0065, 0.0028, t) })) });
  for (let i = 0; i < 460; i++) {
    const t = Math.pow(rnd(), 0.8), a = i * 2.39996 + rnd() * 0.4;
    const up = lerp(0.25, 0.8, t) + (rnd() - 0.5) * 0.3;
    const d = unit([Math.cos(a), up, Math.sin(a)]);
    needles.push({ b: [0, lerp(y0, y1, t), 0], d, l: lerp(0.036, 0.020, t) * lerp(0.85, 1.15, rnd()), side: unit(cross(d, [0, 1, 0.1])), branch: -1 });
  }
}
// Tronc : droit, un peu nerveux, sans jamais sortir de la couronne.
const trunk = [];
for (let i = 0; i <= 22; i++) {
  const t = i / 22, y = lerp(-0.08, P.height - 0.3, t);
  trunk.push({ p: [0.010 * Math.sin(t * 7), y, 0.008 * Math.sin(t * 5 + 1)], r: lerp(0.050, 0.0065, Math.pow(t, 0.85)) + 0.018 * Math.exp(-Math.max(0, y) * 16) });
}
{
  const side = 0.03, cells = new Map(), par = needles.map((_, i) => i);
  const f = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  const at = (p) => p.map((v) => Math.floor(v / side));
  needles.forEach((n, i) => { const k = at(n.b).join(); const o = cells.get(k); if (o === undefined) cells.set(k, i); else par[f(i)] = f(o); });
  for (const [k, i] of cells) {
    const [x, y, z] = k.split(',').map(Number);
    for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) for (let c = -1; c <= 1; c++) { const o = cells.get([x + a, y + b, z + c].join()); if (o !== undefined) par[f(i)] = f(o); }
  }
  const size = new Int32Array(needles.length);
  needles.forEach((_, i) => size[f(i)]++);
  const lost = needles.filter((_, i) => size[f(i)] < 90);
  const gone = new Set(lost);
  for (const br of branches) {
    const own = needles.slice(br.first, br.first + br.count).filter((n) => !gone.has(n));
    br.list = own;
  }
  const rest = needles.filter((n) => !gone.has(n));
  needles.length = 0;
  for (const n of rest) needles.push(n);
  let at0 = 0;
  for (const br of branches) { br.first = at0; br.count = br.list.length; at0 += br.count; delete br.list; }
  log('aiguilles isolées retirées', lost.length);
}
log('aiguilles', needles.length, 'branches', branches.length, 'tubes', tubes.length);

/* ---------- densité ---------- */
const LO = [-1.35, -0.12, -1.35], HI = [1.35, 2.94, 1.35];
const WIDTH = 0.104; // largeur d'une aiguille rapportée à sa longueur
const dens = new Volume(LO, HI, 0.03);
const area = (n) => 0.42 * n.l * n.l * WIDTH;
for (const n of needles) for (const f of [0.25, 0.75]) dens.add(n.b[0] + n.d[0] * n.l * f, n.b[1] + n.d[1] * n.l * f, n.b[2] + n.d[2] * n.l * f, area(n) / 2 / dens.cell ** 3);
for (const t of tubes) for (let i = 1; i < t.rings.length; i++) {
  const a = t.rings[i - 1], b = t.rings[i], l = len(sub(b.p, a.p)), k = Math.max(1, Math.ceil(l / 0.02));
  for (let j = 0; j < k; j++) { const f = (j + 0.5) / k; dens.add(lerp(a.p[0], b.p[0], f), lerp(a.p[1], b.p[1], f), lerp(a.p[2], b.p[2], f), (a.r + b.r) * (l / k) / dens.cell ** 3); }
}

/* ---------- neige ---------- */
const CELL = 0.0105;
const snow = new Volume(LO, HI, CELL);
{
  // Chaque branche porte son propre coussin. Celui du dessus se pose d'abord ; les autres s'arrêtent à deux centimètres de lui,
  // pour qu'une ombre reste entre les étages.
  const owner = new Int16Array(snow.d.length).fill(-1);
  const around = [];
  for (let a = -2; a <= 2; a++) for (let b = -2; b <= 2; b++) for (let c = -2; c <= 2; c++) if (a * a + b * b + c * c <= 5) around.push(a + snow.n[0] * (b + snow.n[1] * c));
  const taken = (o, id) => around.some((d) => { const w = owner[o + d]; return w >= 0 && w !== id; });
  // Neige déjà posée au-dessus de chaque point : elle abrite les branches du dessous.
  const roofs = new Float32Array(snow.n[0] * snow.n[2]);
  const g = CELL, sky = [[0, 1, 0]];
  for (let i = 0; i < 6; i++) sky.push(unit([Math.cos(i * 1.047) * 0.55, 1, Math.sin(i * 1.047) * 0.55]));
  for (const id of branches.map((_, i) => i).sort((a, b) => branches[b].y - branches[a].y)) {
    const br = branches[id];
    let x0 = 9, x1 = -9, z0 = 9, z1 = -9;
    const pts = [];
    for (let i = br.first; i < br.first + br.count; i++) {
      const n = needles[i];
      for (const f of [0.08, 0.3, 0.52, 0.74]) {
        const p = [n.b[0] + n.d[0] * n.l * f, n.b[1] + n.d[1] * n.l * f, n.b[2] + n.d[2] * n.l * f];
        pts.push(p);
        x0 = Math.min(x0, p[0]); x1 = Math.max(x1, p[0]); z0 = Math.min(z0, p[2]); z1 = Math.max(z1, p[2]);
      }
    }
    x0 -= 0.09; z0 -= 0.09; x1 += 0.09; z1 += 0.09;
    const nx = Math.ceil((x1 - x0) / g), nz = Math.ceil((z1 - z0) / g);
    const W = new Float32Array(nx * nz), Hh = new Float32Array(nx * nz), H2 = new Float32Array(nx * nz);
    for (const p of pts) { const o = Math.floor((p[0] - x0) / g) + nx * Math.floor((p[2] - z0) / g); const h = p[1] - br.y; W[o]++; Hh[o] += h; H2[o] += h * h; }
    const load = lerp(0.55, 1.15, rnd());
    const size = clamp(br.reach / 0.8);
    const sig = lerp(0.011, 0.021, size) / g, rad = Math.ceil(sig * 2.6), ker = [];
    for (let i = -rad; i <= rad; i++) ker.push(Math.exp((-i * i) / (2 * sig * sig)));
    const ks = ker.reduce((a, b) => a + b, 0);
    const blur = (A) => {
      const B = new Float32Array(A.length), C = new Float32Array(A.length);
      for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { let v = 0; for (let k = -rad; k <= rad; k++) { const q = x + k; if (q >= 0 && q < nx) v += A[q + nx * z] * ker[k + rad]; } B[x + nx * z] = v / ks; }
      for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) { let v = 0; for (let k = -rad; k <= rad; k++) { const q = z + k; if (q >= 0 && q < nz) v += B[x + nx * q] * ker[k + rad]; } C[x + nx * z] = v / ks; }
      return C;
    };
    const w = blur(W), h1 = blur(Hh), h2 = blur(H2);
    const ref = 1.08; // points par cellule d'une ramure bien fournie
    const tops = new Float32Array(nx * nz).fill(NaN);
    for (let o = 0; o < tops.length; o++) if (w[o] / ref > 0.3) { const mean = h1[o] / w[o]; tops[o] = mean + Math.sqrt(Math.max(0, h2[o] / w[o] - mean * mean)) * 0.62; }
    const rise = (o, d) => { const a = tops[o - d], b = tops[o + d], c = tops[o]; return a === a && b === b ? (b - a) / 2 : a === a ? c - a : b === b ? b - c : 0; };
    const laid = [];
    for (let z = 0; z < nz; z++) for (let x = 0; x < nx; x++) {
      const o = x + nx * z;
      const cov = w[o] / ref;
      if (cov < 0.46) continue;
      const X = x0 + (x + 0.5) * g, Z = z0 + (z + 0.5) * g, top = br.y + tops[o];
      // Au-delà d'une quarantaine de degrés, la neige glisse.
      const slope = Math.hypot(rise(o, 1), rise(o, nx)) / g;
      if (top < ground(X, Z) + 0.045) continue;
      let open = 0;
      for (const d of sky) open += dens.pass(X, top, Z, d[0], d[1], d[2], 0.075, 1.6, 0.03) / sky.length;
      const clump = smooth(0.22, 0.62, 0.62 * noise(X * 7.5 + 3, br.y * 9, Z * 7.5) + 0.38 * noise(X * 17, br.y * 9 + 5, Z * 17));
      const q = smooth(0.46, 1.25, cov);
      const t = P.snowDepth * lerp(0.42, 1, size) * Math.sqrt(1 - (1 - q) * (1 - q)) * smooth(0.05, 0.6, open) * lerp(0.0, 1.15, clump) * load * lerp(0.45, 1.5, 0.6 * noise(X * 30, br.y * 20, Z * 30) + 0.4 * noise(X * 71, br.y * 20 + 7, Z * 71)) * (1 - 0.4 * smooth(P.height - 0.25, P.height, top))
        * (1 - smooth(0.75, 1.35, slope)) * lerp(1, 0.5, smooth(0.004, 0.030, roofs[snow.index(X, 0, Z) % snow.n[0] + snow.n[0] * Math.floor(snow.index(X, 0, Z) / (snow.n[0] * snow.n[1]))]));
      if (t < 0.007) continue;
      laid.push([X, Z, t]);
      const bottom = top - 0.012, roof = top + t;
      for (let y = Math.floor((bottom - LO[1]) / g) - 1; y <= Math.ceil((roof - LO[1]) / g) + 1; y++) {
        const Y = LO[1] + (y + 0.5) * g;
        const v = clamp((Y - bottom) / g + 0.5) * clamp((roof - Y) / g + 0.5);
        const i = snow.index(X, Y, Z);
        if (i < 0 || v <= snow.d[i] || taken(i, id)) continue;
        snow.d[i] = v;
        if (v > 0.3) owner[i] = id;
      }
    }
    for (const [X, Z, t] of laid) { const i = snow.index(X, 0, Z); roofs[i % snow.n[0] + snow.n[0] * Math.floor(i / (snow.n[0] * snow.n[1]))] += t; }
  }
}
snow.blur(0.0080, 0.0070, 0.0080);
// Grain : une neige trop lisse ressemble à de la pâte.
for (let k = 0; k < snow.n[2]; k++) for (let j = 0; j < snow.n[1]; j++) for (let i = 0; i < snow.n[0]; i++) {
  const o = i + snow.n[0] * (j + snow.n[1] * k);
  if (snow.d[o] < 0.05 || snow.d[o] > 0.97) continue;
  snow.d[o] += (noise(i * 0.33, j * 0.33, k * 0.33) - 0.5) * 0.36 + (noise(i * 0.8 + 9, j * 0.8, k * 0.8) - 0.5) * 0.26;
}
snow.blur(0.0045, 0.0045, 0.0045);
const soft = new Volume(LO, HI, CELL);
soft.d.set(snow.d);
soft.blur(0.008, 0.008, 0.008);
const wide = new Volume(LO, HI, CELL);
wide.d.set(soft.d);
wide.blur(0.014, 0.012, 0.014);
log('volume de neige prêt');
let sn = surface(snow, 0.4);
log('neige brute', sn.idx.length / 3, 'triangles');
// La neige repose sur les aiguilles : on ne dessine pas son dessous, ce sont elles qu'on doit voir.
{
  const idx = [];
  let thin = 0;
  for (let t = 0; t < sn.idx.length; t += 3) {
    const p = [0, 1, 2].map((k) => (sn.pos[sn.idx[t] * 3 + k] + sn.pos[sn.idx[t + 1] * 3 + k] + sn.pos[sn.idx[t + 2] * 3 + k]) / 3);
    const up = gradient(wide, ...p, CELL * 1.5)[1];
    if (up < -0.72) continue;
    // Voiles fins qui pendent : la vraie neige tomberait.
    if (up < 0.30 && wide.at(...p) < 0.15) { thin++; continue; }
    idx.push(sn.idx[t], sn.idx[t + 1], sn.idx[t + 2]);
  }
  sn.idx = idx;
  log('sans le dessous', idx.length / 3, 'triangles, voiles retirés', thin);
}

// La neige bloque aussi la lumière.
const shade = new Volume(LO, HI, 0.03);
shade.d.set(dens.d);
for (let k = 0; k < snow.n[2]; k++) for (let j = 0; j < snow.n[1]; j++) for (let i = 0; i < snow.n[0]; i++) {
  const v = snow.d[i + snow.n[0] * (j + snow.n[1] * k)];
  if (v > 0.25) shade.add(LO[0] + (i + 0.5) * snow.cell, LO[1] + (j + 0.5) * snow.cell, LO[2] + (k + 0.5) * snow.cell, v * 24 * (snow.cell / shade.cell) ** 3);
}

/* ---------- lumière du ciel et tri des aiguilles cachées ---------- */
const DIRS = [];
for (let i = 0; i < 44; i++) { const y = 1 - (2 * (i + 0.5)) / 44, r = Math.sqrt(1 - y * y), a = i * 2.39996; DIRS.push([r * Math.cos(a), y, r * Math.sin(a)]); }
const open = (p, start) => {
  let sky = 0, ws = 0, see = 0, wv = 0;
  for (const d of DIRS) {
    const v = shade.pass(p[0], p[1], p[2], d[0], d[1], d[2], start, 2.4, 0.032);
    if (d[1] > -0.05) { const w = 0.25 + d[1]; sky += v * w; ws += w; }
    if (Math.abs(d[1]) < 0.45) { see += v; wv++; }
  }
  return [sky / ws, see / wv];
};
for (const n of needles) {
  const m = [n.b[0] + n.d[0] * n.l * 0.6, n.b[1] + n.d[1] * n.l * 0.6, n.b[2] + n.d[2] * n.l * 0.6];
  [n.sky, n.see] = open(m, 0.022);
  n.frost = clamp(Math.max(snow.at(m[0], m[1] - 0.004, m[2]) * 0.9 + snow.at(m[0], m[1] - 0.018, m[2]) * 0.5, smooth(0.02, 0.30, wide.at(m[0], m[1] - 0.006, m[2]))));
  n.key = Math.log(n.see + 0.004) + (rnd() - 0.5) * 1.6 + (snow.at(m[0], m[1], m[2]) > 0.75 ? -3 : 0);
}
log('lumière du ciel calculée');
const kept = needles.slice().sort((a, b) => b.key - a.key).slice(0, P.budget);
log('aiguilles gardées', kept.length, 'visibilité minimale', kept[kept.length - 1].see.toFixed(3));

/* ---------- neige : allègement, normales, ombre ---------- */
await MeshoptSimplifier.ready;
await MeshoptEncoder.ready;
{
  // Retire les miettes et ce que personne ne peut voir.
  const n = sn.pos.length / 3, par = new Int32Array(n).map((_, i) => i);
  const f = (x) => { while (par[x] !== x) { par[x] = par[par[x]]; x = par[x]; } return x; };
  for (let t = 0; t < sn.idx.length; t += 3) { const a = f(sn.idx[t]); par[f(sn.idx[t + 1])] = a; par[f(sn.idx[t + 2])] = f(a); }
  const size = new Int32Array(n);
  for (let t = 0; t < sn.idx.length; t += 3) size[f(sn.idx[t])]++;
  const see = new Float32Array(n).fill(-1);
  const seen = (i) => { if (see[i] < 0) { const p = [sn.pos[i * 3], sn.pos[i * 3 + 1], sn.pos[i * 3 + 2]]; let s = 0; for (let k = 0; k < DIRS.length; k += 2) if (Math.abs(DIRS[k][1]) < 0.75) s = Math.max(s, shade.pass(p[0], p[1], p[2], ...DIRS[k], 0.045, 2.4, 0.04)); see[i] = s; } return see[i]; };
  const idx = [];
  for (let t = 0; t < sn.idx.length; t += 3) { const [a, b, c] = [sn.idx[t], sn.idx[t + 1], sn.idx[t + 2]]; if (size[f(a)] < 150) continue; if (Math.max(seen(a), seen(b), seen(c)) < 0.03) continue; idx.push(a, b, c); }
  log('neige visible', idx.length / 3, 'triangles');
  const [ni, err] = MeshoptSimplifier.simplify(new Uint32Array(idx), sn.pos, 3, Math.min(idx.length, P.snowTris * 3), 0.02);
  const [remap, count] = MeshoptEncoder.reorderMesh(ni, true, true);
  const pos = new Float32Array(count * 3);
  for (let i = 0; i < n; i++) if (remap[i] !== 0xffffffff) for (let k = 0; k < 3; k++) pos[remap[i] * 3 + k] = sn.pos[i * 3 + k];
  sn = { pos, idx: ni };
  log('neige allégée', ni.length / 3, 'triangles', count, 'sommets, écart', err.toFixed(4));
}
sn.nor = new Float32Array(sn.pos.length);
sn.sky = new Float32Array(sn.pos.length / 3);
for (let i = 0; i < sn.sky.length; i++) {
  const p = [sn.pos[i * 3], sn.pos[i * 3 + 1], sn.pos[i * 3 + 2]];
  const nn = gradient(soft, ...p, CELL);
  sn.nor.set(nn, i * 3);
  let s = 0, w = 0;
  for (const d of DIRS) { const c = dot(d, nn); if (c < 0.05) continue; const k = c * (0.35 + 0.65 * clamp(d[1] + 0.25)); s += k * shade.pass(p[0] + nn[0] * 0.02, p[1] + nn[1] * 0.02, p[2] + nn[2] * 0.02, d[0], d[1], d[2], 0.03, 2.4, 0.032); w += k; }
  sn.sky[i] = w ? s / w : 0;
}
log('neige éclairée');

/* ---------- guirlande ---------- */
const skin = (y, a, depth) => {
  const c = Math.cos(a), s = Math.sin(a);
  let sum = 0;
  for (let r = 1.3; r > 0.02; r -= 0.012) { sum += shade.at(c * r, y, s * r) * 0.012; if (sum > depth) return r; }
  return 0.03;
};
const bulbs = [], wires = [];
const garland = (y0, y1, step, rise, depth, inner, phase) => {
  const path = [];
  let a = phase, y = y0;
  while (y < y1) {
    const t = (y - y0) / (y1 - y0), wob = (noise(a * 1.7, 3, phase) - 0.5) * 0.09;
    const deep = depth * lerp(0.3, 1, smooth(0.7, 1.5, y));
    let best = -9, by = y;
    for (let k = -3; k <= 3; k++) { // la corde repose sur le dessus d'une branche
      const yy = y + wob + k * 0.017, r = skin(yy, a, deep);
      const sc = dens.at(Math.cos(a) * r * 0.97, yy - 0.03, Math.sin(a) * r * 0.97) - dens.at(Math.cos(a) * r * 0.97, yy + 0.03, Math.sin(a) * r * 0.97) - Math.abs(k) * 0.25;
      if (sc > best) { best = sc; by = yy; }
    }
    const r = skin(by, a, deep) * inner;
    path.push([a, by, Math.max(r, 0.035)]);
    const ds = step * lerp(1, 1.3, smooth(1.7, 2.3, y));
    a += ds / Math.max(r, 0.09);
    y += (lerp(rise[0], rise[1], t) * ds) / (2 * Math.PI * Math.max(r, 0.09));
  }
  const pick = (i, k) => path[clamp(i, 0, path.length - 1)][k];
  const pts = path.map((p, i) => {
    const r = (pick(i - 2, 2) + 2 * pick(i - 1, 2) + 3 * p[2] + 2 * pick(i + 1, 2) + pick(i + 2, 2)) / 9;
    const yy = (pick(i - 1, 1) + 2 * p[1] + pick(i + 1, 1)) / 4;
    return [Math.cos(p[0]) * r, yy, Math.sin(p[0]) * r];
  });
  wires.push(pts);
  pts.forEach((p) => bulbs.push(p));
};
garland(0.22, P.height - 0.05, 0.095, [0.135, 0.12], 0.42, 1, 0.4);
garland(0.34, P.height - 0.35, 0.145, [0.30, 0.2], 0.9, 0.62, 2.1);
log('ampoules', bulbs.length);

/* ---------- boules ---------- */
const cand = [];
for (const t of tubes) {
  if (t.main || t.branch < 0) continue;
  const p = t.rings[t.rings.length - 1].p;
  const r = Math.hypot(p[0], p[2]), a = Math.atan2(p[2], p[0]);
  if (p[1] < 0.27 || p[1] > P.height - 0.12) continue;
  // Une boule accrochée tout au bout d'une branche isolée semble flotter à côté du sapin.
  if (r > (0.98 * Math.pow(1 - clamp((p[1] - Y0) / (Y1 - Y0)), 0.98) + 0.085) * 0.93) continue;
  const out = [Math.cos(a), 0, Math.sin(a)];
  const free = dens.pass(p[0], p[1] - 0.05, p[2], out[0], 0, out[2], 0.03, 1, 0.02);
  if (free < 0.45) continue;
  const block = dens.at(p[0] + out[0] * 0.02, p[1] - 0.06, p[2] + out[2] * 0.02);
  const R = lerp(0.066, 0.036, p[1] / P.height);
  const c = [p[0] + out[0] * R * 0.35, p[1] - R * 1.32, p[2] + out[2] * R * 0.35];
  if (c[1] - R < ground(c[0], c[2]) + 0.02) continue; // une boule pend, elle ne touche pas la neige
  let buried = 0;
  for (let i = 0; i < 40; i++) { const y = 1 - (2 * (i + 0.5)) / 40, q = Math.sqrt(1 - y * y), k = R * (i % 2 ? 1 : 0.6); buried += snow.at(c[0] + Math.cos(i * 2.4) * q * k, c[1] + y * k, c[2] + Math.sin(i * 2.4) * q * k) > 0.35 ? 1 : 0; }
  if (buried > 2) continue;
  cand.push({ p, a, r, score: free - block * 0.08 + rnd() * 0.35 });
}
cand.sort((x, y) => y.score - x.score);
const baubles = [], spare = [];
const far = (list, p, d) => list.every((o) => (o.p[0] - p[0]) ** 2 + (o.p[1] - p[1]) ** 2 + (o.p[2] - p[2]) ** 2 > d * d);
for (const c of cand) {
  const t = c.p[1] / P.height;
  if (baubles.length < 66 && far(baubles, c.p, lerp(0.29, 0.17, t))) baubles.push(c);
}
// On tourne autour du sapin : aucun côté ne doit en montrer moins que la face. On complète les plus pauvres, un peu plus serré.
const seen = (a, list) => list.filter((o) => Math.cos(o.a - a) > Math.cos(65 * Math.PI / 180)).length;
const side = Array.from({ length: 24 }, (_, i) => (i * Math.PI) / 12);
const most = Math.max(...side.map((a) => seen(a, baubles)));
log('boules visibles selon le côté, avant', side.map((a) => seen(a, baubles)).join(' '));
for (let n = 0; n < 16; n++) {
  const poor = side.map((a) => [seen(a, baubles), a]).sort((x, y) => x[0] - y[0])[0];
  if (poor[0] >= most - 1) break;
  const more = cand.filter((c) => Math.cos(c.a - poor[1]) > 0.72 && !baubles.includes(c) && far(baubles, c.p, lerp(0.24, 0.15, c.p[1] / P.height)));
  if (!more.length) break;
  baubles.push(more[0]);
}
log('boules visibles selon le côté, après', side.map((a) => seen(a, baubles)).join(' '));
for (const c of cand) if (spare.length < 160 && far(baubles, c.p, 0.1) && far(spare, c.p, 0.095)) spare.push(c);
const hang = (list) => list.map((c, i) => {
  const t = c.p[1] / P.height, R = lerp(0.066, 0.036, t) * [1, 0.8, 0.64][i % 3];
  return [c.p[0] + Math.cos(c.a) * R * 0.35, c.p[1] - 0.004, c.p[2] + Math.sin(c.a) * R * 0.35, R].map((x) => +x.toFixed(4));
});
log('boules', baubles.length, 'crochets libres', spare.length, 'candidats', cand.length);

/* ---------- écriture ---------- */
const Q = { lo: [-1.6, -0.2, -1.6], size: 3.3 };
const q16 = (p, k) => clamp(Math.round(((p - Q.lo[k]) / Q.size) * 65535), 0, 65535);
const oct = (v) => {
  const l = Math.abs(v[0]) + Math.abs(v[1]) + Math.abs(v[2]) || 1;
  let x = v[0] / l, z = v[2] / l;
  if (v[1] < 0) [x, z] = [(1 - Math.abs(z)) * (x < 0 ? -1 : 1), (1 - Math.abs(x)) * (z < 0 ? -1 : 1)];
  return [clamp(Math.round(x * 127), -127, 127), clamp(Math.round(z * 127), -127, 127)];
};
/** Repère fixe autour d'une direction : le même calcul est refait dans la page. */
const frame = (d) => { const u = unit(cross(Math.abs(d[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], d)); return [u, cross(d, u)]; };
const sections = {};
const chunks = [];
let offset = 0;
const put = (name, arr) => {
  const b = Buffer.from(arr.buffer, arr.byteOffset, arr.byteLength);
  sections[name] = [offset, arr.length, arr.constructor.name];
  chunks.push(b);
  const pad = (4 - (b.length % 4)) % 4;
  if (pad) chunks.push(Buffer.alloc(pad));
  offset += b.length + pad;
};
const delta = (A, stride) => { for (let i = A.length - 1; i >= stride; i--) A[i] -= A[i - stride]; return A; };
const morton = (p) => {
  let r = 0;
  const v = [0, 1, 2].map((k) => clamp(Math.floor(((p[k] - Q.lo[k]) / Q.size) * 1024), 0, 1023));
  for (let b = 9; b >= 0; b--) for (let k = 0; k < 3; k++) r = r * 2 + ((v[k] >> b) & 1);
  return r;
};
// Les aiguilles sont rangées en cinq lots : on peut n'en dessiner qu'une partie.
const lots = [0.35, 0.5, 0.7, 0.85, 1];
for (const n of kept) { const u = rnd(); n.lot = lots.findIndex((x) => u < x); n.m = morton(n.b); }
kept.sort((a, b) => a.lot - b.lot || a.m - b.m);
{
  const N = kept.length, pos = new Uint16Array(N * 3), dir = new Int8Array(N * 2), misc = new Uint8Array(N * 5);
  kept.forEach((n, i) => {
    for (let k = 0; k < 3; k++) pos[i * 3 + k] = q16(n.b[k], k);
    dir.set(oct(n.d), i * 2);
    const [u, v] = frame(n.d);
    const ang = Math.atan2(dot(n.side, v), dot(n.side, u));
    misc[i * 5] = clamp(Math.round((n.l / 0.09) * 255), 1, 255);
    misc[i * 5 + 1] = Math.round((((ang / Math.PI) % 1) + 1) % 1 * 255);
    misc[i * 5 + 2] = Math.round(clamp(n.sky) * 255);
    misc[i * 5 + 3] = Math.round(clamp(n.see) * 255);
    misc[i * 5 + 4] = Math.round(clamp(n.frost) * 255);
  });
  put('needlePos', delta(pos, 3));
  put('needleDir', dir);
  put('needleMisc', misc);
}
{
  // Rameaux : lignes brisées simplifiées, dessinées en rubans face à l'écran.
  const simp = (r) => {
    if (r.length <= 2) return r;
    const a = r[0].p, b = r[r.length - 1].p, d = unit(sub(b, a));
    let worst = 0, wi = 0;
    for (let i = 1; i < r.length - 1; i++) { const v = sub(r[i].p, a), h = dot(v, d); const e = len([v[0] - d[0] * h, v[1] - d[1] * h, v[2] - d[2] * h]); if (e > worst) { worst = e; wi = i; } }
    if (worst < 0.004) return [r[0], r[r.length - 1]];
    return [...simp(r.slice(0, wi + 1)), ...simp(r.slice(wi)).slice(1)];
  };
  const pos = [], rad = [], sky = [], count = [];
  for (const t of tubes) {
    const mid = t.rings[Math.floor(t.rings.length / 2)].p;
    if (!t.main && open(mid, 0.03)[1] < 0.02) continue;
    const r = simp(t.rings.filter((x, i) => i === 0 || len(sub(x.p, t.rings[i - 1].p)) > 0.002));
    if (r.length < 2) continue;
    count.push(r.length);
    for (const x of r) { for (let k = 0; k < 3; k++) pos.push(q16(x.p[k], k)); rad.push(clamp(Math.round((Math.max(x.r, 0.0009) / 0.03) * 255), 1, 255)); sky.push(Math.round(clamp(open(x.p, 0.03)[0]) * 255)); }
  }
  put('tubePos', delta(new Uint16Array(pos), 3));
  put('tubeCount', new Uint8Array(count));
  put('tubeRad', new Uint8Array(rad));
  put('tubeSky', new Uint8Array(sky));
  log('rameaux', count.length, 'anneaux', rad.length);
}
{
  const n = sn.sky.length, pos = new Uint16Array(n * 3), nor = new Int8Array(n * 2), sky = new Uint8Array(n);
  for (let i = 0; i < n; i++) { for (let k = 0; k < 3; k++) pos[i * 3 + k] = q16(sn.pos[i * 3 + k], k); nor.set(oct([sn.nor[i * 3], sn.nor[i * 3 + 1], sn.nor[i * 3 + 2]]), i * 2); sky[i] = Math.round(clamp(sn.sky[i]) * 255); }
  const idx = new Int32Array(sn.idx.length);
  let last = 0;
  for (let i = 0; i < idx.length; i++) { idx[i] = sn.idx[i] - last; last = sn.idx[i]; }
  put('snowPos', delta(pos, 3));
  put('snowNor', nor);
  put('snowSky', sky);
  put('snowIdx', idx);
}
const flat = (list) => { const a = new Uint16Array(list.length * 3); list.forEach((p, i) => p.slice(0, 3).forEach((x, k) => (a[i * 3 + k] = q16(x, k)))); return a; };
put('bulbs', flat(bulbs));
const head = {
  v: 1, quant: Q, height: P.height, width: WIDTH, lots: lots.map((l, i) => kept.filter((n) => n.lot <= i).length),
  wires: wires.map((w) => w.length),
  trunk: trunk.map((r) => [...r.p, r.r].map((x) => +x.toFixed(4))),
  baubles: hang(baubles), hooks: hang(spare), sections,
};
const json = Buffer.from(JSON.stringify(head));
const headPad = (4 - ((8 + json.length) % 4)) % 4;
const lead = Buffer.alloc(8);
lead.write('SAPN', 0);
lead.writeUInt32LE(json.length + headPad, 4);
const raw = Buffer.concat([lead, json, Buffer.alloc(headPad, 32), ...chunks]);
fs.mkdirSync(OUT, { recursive: true });
const gz = zlib.gzipSync(raw, { level: 9 });
fs.writeFileSync(new URL('sapin.bin', OUT), gz);
log('sapin.bin', (raw.length / 1e6).toFixed(2), 'Mo, compressé', (gz.length / 1e6).toFixed(2), 'Mo');
