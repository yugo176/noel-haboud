// Découpe les sapins de Poly Haven en vraies branches réutilisables.
// Une branche = son bois, ses rameaux et ses aiguilles, ramenés au repère de son point d'attache.
import { openGltf, components } from './gltf.mjs';

const DIR = new URL('../../sources/polyhaven-fir-sapling-medium/', import.meta.url);

/** Anneaux d'un tube : centres et rayons, de la base vers la pointe. */
function tubeRings(mesh, comp, sides) {
  const P = (i) => [mesh.pos[i * 3], mesh.pos[i * 3 + 1], mesh.pos[i * 3 + 2]];
  const groups = [];
  if (sides) {
    // Bois : cinq sommets par anneau, dans l'ordre.
    const v = [...comp.verts].sort((x, y) => x - y);
    for (let i = 0; i + sides <= v.length; i += sides) groups.push(v.slice(i, i + sides));
  } else {
    // Rameaux : un anneau partage la même coordonnée de texture dans la longueur.
    const v = comp.verts.map((i) => ({ i, t: mesh.uv[i * 2 + 1] })).sort((x, y) => y.t - x.t);
    let last = Infinity;
    for (const { i, t } of v) {
      if (last - t > 0.004) groups.push([]);
      groups[groups.length - 1].push(i);
      last = t;
    }
  }
  return groups.map((g) => {
    const c = [0, 0, 0];
    for (const i of g) P(i).forEach((x, k) => (c[k] += x / g.length));
    let r = 0;
    for (const i of g) r += Math.sqrt(dist2(P(i), c)) / g.length;
    return { p: c, r };
  });
}

/** Aiguille : base, pointe, milieu et demi-largeur orientée. */
function needle(mesh, comp) {
  const rows = comp.verts.map((i) => ({ i, v: mesh.uv[i * 2 + 1] })).sort((a, b) => b.v - a.v);
  const P = (i) => [mesh.pos[i * 3], mesh.pos[i * 3 + 1], mesh.pos[i * 3 + 2]];
  const mid = (a, b) => [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
  const base = mid(P(rows[0].i), P(rows[1].i));
  const tip = mid(P(rows[8].i), P(rows[9].i));
  const a = P(rows[4].i);
  const b = P(rows[5].i);
  return { base, tip, mid: mid(a, b), side: [(b[0] - a[0]) / 2, (b[1] - a[1]) / 2, (b[2] - a[2]) / 2] };
}

const dist2 = (a, b) => (a[0] - b[0]) ** 2 + (a[1] - b[1]) ** 2 + (a[2] - b[2]) ** 2;

/** Point le plus proche sur une ligne brisée : distance au carré. */
function polyDist2(p, rings) {
  let best = Infinity;
  for (let i = 0; i < rings.length - 1; i++) {
    const a = rings[i].p;
    const b = rings[i + 1].p;
    const d = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l2 = d[0] * d[0] + d[1] * d[1] + d[2] * d[2] || 1e-12;
    let t = ((p[0] - a[0]) * d[0] + (p[1] - a[1]) * d[1] + (p[2] - a[2]) * d[2]) / l2;
    t = Math.max(0, Math.min(1, t));
    const q = [a[0] + d[0] * t, a[1] + d[1] * t, a[2] + d[2] * t];
    best = Math.min(best, dist2(p, q));
  }
  return best;
}

export function loadVariant(letter) {
  const g = openGltf(DIR.pathname.replace(/^\/([A-Za-z]:)/, '$1'), 'fir_sapling_medium_2k.gltf', 'fir_sapling_medium.bin');
  const v = g.variant(letter);

  const wood = components(v.branches).map((c) => ({ rings: c.tris.length / 3 === 1100 ? [] : tubeRings(v.branches, c, 5), tris: c.tris.length / 3 }));
  const trunk = wood.find((w) => w.tris === 1100);
  const mains = wood.filter((w) => w !== trunk);

  const comps = components(v.twigs);
  const needles = [];
  const stems = [];
  for (const c of comps) {
    if (c.verts.length === 10 && c.tris.length === 24) needles.push(needle(v.twigs, c));
    else stems.push({ rings: tubeRings(v.twigs, c, 0) });
  }

  // Le tronc a quatre faces de plus : on recalcule son axe par tranches de hauteur.
  const T = [];
  {
    const comp = components(v.branches).find((c) => c.tris.length / 3 === 1100);
    const pos = v.branches.pos;
    const ys = comp.verts.map((i) => pos[i * 3 + 1]);
    const top = Math.max(...ys);
    for (let y = 0; y <= top; y += top / 40) {
      let sx = 0, sz = 0, n = 0;
      for (const i of comp.verts) if (Math.abs(pos[i * 3 + 1] - y) < top / 40) { sx += pos[i * 3]; sz += pos[i * 3 + 2]; n++; }
      if (!n) continue;
      let r = 0;
      for (const i of comp.verts) if (Math.abs(pos[i * 3 + 1] - y) < top / 40) r += Math.hypot(pos[i * 3] - sx / n, pos[i * 3 + 2] - sz / n) / n;
      T.push({ p: [sx / n, y, sz / n], r });
    }
  }
  trunk.rings = T;

  // Chaque rameau est rattaché au bois le plus proche de sa base, chaque aiguille au rameau le plus proche.
  const owners = [{ kind: 'top', rings: trunk.rings }, ...mains.map((m) => ({ kind: 'main', rings: m.rings }))];
  const pending = stems.map((s, i) => ({ s, i }));
  const stemOwner = new Int32Array(stems.length).fill(-1);
  for (const { s, i } of pending) {
    let best = Infinity, who = 0;
    owners.forEach((o, k) => {
      const d = polyDist2(s.rings[0].p, o.rings);
      if (d < best) { best = d; who = k; }
    });
    // Un rameau secondaire part d'un autre rameau : on le suit jusqu'à la branche.
    s.gap = Math.sqrt(best);
    stemOwner[i] = who;
  }
  for (let pass = 0; pass < 3; pass++) {
    stems.forEach((s, i) => {
      if (s.gap < 0.02) return;
      let best = s.gap * s.gap, who = -1;
      stems.forEach((o, k) => {
        if (k === i) return;
        const d = polyDist2(s.rings[0].p, o.rings);
        if (d < best) { best = d; who = k; }
      });
      if (who >= 0) stemOwner[i] = stemOwner[who];
    });
  }

  // Grille de recherche des rameaux pour rattacher vite les aiguilles.
  const cell = 0.12;
  const grid = new Map();
  const key = (x, y, z) => `${Math.floor(x / cell)},${Math.floor(y / cell)},${Math.floor(z / cell)}`;
  const put = (p, id) => {
    const k = key(...p);
    let l = grid.get(k);
    if (!l) grid.set(k, (l = []));
    l.push([p, id]);
  };
  const along = (rings, id) => {
    for (let i = 0; i < rings.length - 1; i++) {
      const a = rings[i].p, b = rings[i + 1].p;
      const n = Math.max(1, Math.ceil(Math.sqrt(dist2(a, b)) / 0.03));
      for (let k = 0; k < n; k++) put([a[0] + ((b[0] - a[0]) * k) / n, a[1] + ((b[1] - a[1]) * k) / n, a[2] + ((b[2] - a[2]) * k) / n], id);
    }
    put(rings[rings.length - 1].p, id);
  };
  stems.forEach((s, i) => along(s.rings, stemOwner[i]));
  mains.forEach((m, i) => along(m.rings, i + 1));
  let lost = 0;
  for (const nd of needles) {
    let best = Infinity, who = -1;
    const [cx, cy, cz] = nd.base.map((x) => Math.floor(x / cell));
    for (let x = -1; x <= 1; x++) for (let y = -1; y <= 1; y++) for (let z = -1; z <= 1; z++) {
      for (const [p, id] of grid.get(`${cx + x},${cy + y},${cz + z}`) || []) {
        const d = dist2(p, nd.base);
        if (d < best) { best = d; who = id; }
      }
    }
    if (who < 0) lost++;
    nd.owner = who;
  }

  const units = owners.map((o, k) => ({
    kind: o.kind,
    from: letter,
    wood: k ? mains[k - 1].rings : [],
    stems: stems.filter((_, i) => stemOwner[i] === k).map((s) => s.rings),
    needles: needles.filter((n) => n.owner === k),
  }));
  return { letter, trunk: trunk.rings, units, lost };
}

if (process.argv[1] && import.meta.url.endsWith(process.argv[1].replace(/\\/g, '/').split('/').pop())) {
  for (const l of process.argv.slice(2)) {
    const t = Date.now();
    const v = loadVariant(l);
    const n = v.units.map((u) => u.needles.length);
    console.log(l, 'unités', v.units.length, 'aiguilles', n.reduce((a, b) => a + b, 0), 'perdues', v.lost, 'tronc', v.trunk.length, 'ms', Date.now() - t);
    console.log(' aiguilles par unité', n.join(' '));
    console.log(' rameaux par unité', v.units.map((u) => u.stems.length).join(' '));
    const u = v.units[1];
    console.log(' ex. bois', u.wood.map((r) => r.p.map((x) => x.toFixed(2)).join(',') + ' r' + r.r.toFixed(3)).join(' | '));
    console.log(' ex. rameau', u.stems[0].map((r) => r.p.map((x) => x.toFixed(2)).join(',') + ' r' + r.r.toFixed(4)).join(' | '));
    const a = u.needles[5];
    console.log(' ex. aiguille', JSON.stringify(a), 'long', Math.hypot(a.tip[0] - a.base[0], a.tip[1] - a.base[1], a.tip[2] - a.base[2]).toFixed(4), 'larg', (2 * Math.hypot(...a.side)).toFixed(4));
  }
}
