// Lecture minimale du glTF de Poly Haven : un fichier .gltf et un .bin.
import fs from 'node:fs';

const TYPES = { 5126: Float32Array, 5125: Uint32Array, 5123: Uint16Array };
const SIZE = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };

export function openGltf(dir, file, binFile) {
  const g = JSON.parse(fs.readFileSync(dir + file, 'utf8'));
  const bin = fs.readFileSync(dir + binFile);
  const read = (i) => {
    const a = g.accessors[i];
    const v = g.bufferViews[a.bufferView];
    const start = bin.byteOffset + (v.byteOffset || 0) + (a.byteOffset || 0);
    const T = TYPES[a.componentType];
    const n = a.count * SIZE[a.type];
    return new T(bin.buffer.slice(start, start + n * T.BYTES_PER_ELEMENT));
  };
  return {
    /** Renvoie les maillages d'une variante ('a', 'b' ou 'c'), rangés par matière. */
    variant(letter) {
      const node = g.nodes.find((n) => n.name.includes(`_${letter}_LOD0`));
      const out = {};
      for (const p of g.meshes[node.mesh].primitives) {
        const name = g.materials[p.material].name.replace('fir_sapling_medium_', '');
        out[name] = {
          pos: read(p.attributes.POSITION),
          nor: read(p.attributes.NORMAL),
          uv: read(p.attributes.TEXCOORD_0),
          idx: Uint32Array.from(read(p.indices)),
        };
      }
      return out;
    },
  };
}

/** Sépare un maillage en morceaux reliés entre eux. */
export function components(mesh) {
  const n = mesh.pos.length / 3;
  const parent = new Int32Array(n);
  for (let i = 0; i < n; i++) parent[i] = i;
  const find = (x) => {
    while (parent[x] !== x) {
      parent[x] = parent[parent[x]];
      x = parent[x];
    }
    return x;
  };
  const { idx } = mesh;
  for (let t = 0; t < idx.length; t += 3) {
    const a = find(idx[t]);
    parent[find(idx[t + 1])] = a;
    parent[find(idx[t + 2])] = find(a);
  }
  const map = new Map();
  for (let t = 0; t < idx.length; t += 3) {
    const r = find(idx[t]);
    let c = map.get(r);
    if (!c) map.set(r, (c = { tris: [], verts: new Set() }));
    c.tris.push(idx[t], idx[t + 1], idx[t + 2]);
    c.verts.add(idx[t]).add(idx[t + 1]).add(idx[t + 2]);
  }
  return [...map.values()].map((c) => ({ tris: c.tris, verts: [...c.verts] }));
}
