import * as T from 'three';
import { FRAGMENT_HEAD, VERTEX_COMMON } from './glsl';

/** Petit bloc de bruit répétable : pente du relief en couleur, valeur dans le quatrième canal. */
function grain(): T.Data3DTexture {
  const n = 32;
  const v = new Float32Array(n ** 3);
  let s = 7;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const at = (x: number, y: number, z: number) => ((x + n) % n) + n * (((y + n) % n) + n * ((z + n) % n));
  for (const [step, gain] of [[4, 0.55], [2, 0.3], [1, 0.15]] as const) {
    const m = n / step;
    const g = Float32Array.from({ length: m ** 3 }, rnd);
    const f = (t: number) => t * t * (3 - 2 * t);
    for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
      const [a, b, c] = [x / step, y / step, z / step];
      const [i, j, k] = [Math.floor(a), Math.floor(b), Math.floor(c)];
      let sum = 0;
      for (let q = 0; q < 8; q++) {
        const [p, r, t] = [q & 1, (q >> 1) & 1, q >> 2];
        const w = (p ? f(a - i) : 1 - f(a - i)) * (r ? f(b - j) : 1 - f(b - j)) * (t ? f(c - k) : 1 - f(c - k));
        sum += w * g[((i + p) % m) + m * (((j + r) % m) + m * ((k + t) % m))]!;
      }
      v[at(x, y, z)]! += sum * gain;
    }
  }
  const d = new Uint8Array(n ** 3 * 4);
  const q = (x: number) => Math.max(0, Math.min(255, Math.round(127.5 + x * 420)));
  for (let z = 0; z < n; z++) for (let y = 0; y < n; y++) for (let x = 0; x < n; x++) {
    const o = at(x, y, z);
    d.set([q(v[at(x + 1, y, z)]! - v[at(x - 1, y, z)]!), q(v[at(x, y + 1, z)]! - v[at(x, y - 1, z)]!), q(v[at(x, y, z + 1)]! - v[at(x, y, z - 1)]!), Math.round(v[o]! * 255)], o * 4);
  }
  const t = new T.Data3DTexture(d, n, n, n);
  t.format = T.RGBAFormat;
  t.minFilter = T.LinearMipmapLinearFilter;
  t.magFilter = T.LinearFilter;
  t.wrapS = t.wrapT = t.wrapR = T.RepeatWrapping;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Valeurs communes à tous les objets : une seule mise à jour par image. */
export const U = {
  uVP: { value: new T.Matrix4() },
  uIVP: { value: new T.Matrix4() },
  uFrame: { value: 0 },
  uEye: { value: new T.Vector3() },
  uMir: { value: 1 },
  uJ2: { value: new T.Vector2() },
  uJ3: { value: new T.Vector3() },
  uGrain: { value: grain() },
  uPx: { value: 0.002 }, // taille d'un pixel à un mètre
  uL: { value: null as T.Data3DTexture | null },
  uSh: { value: null as T.Texture | null },
  uM: { value: new T.Matrix4() },
  uMoonL: { value: new T.Vector3(-0.55, 0.55, -0.6).normalize() },
  uMoonC: { value: new T.Color(0.62, 0.86, 1.45) },
  uAmb: { value: new T.Color(0.085, 0.15, 0.31) },
  uWarm: { value: new T.Color(1, 0.55, 0.22) },
  uK: { value: 0.0056 },
  /** Guirlande multicolore : 1 si elle l'est, couleur des ampoules tour à tour, puis leur mélange en chaque point. */
  uMix: { value: 0 },
  uTones: { value: Array.from({ length: 5 }, () => new T.Vector3(1, 1, 1)) },
  uHue: { value: null as T.Data3DTexture | null },
  /** Teinte de ce qui est peint par-dessus l'image finie : éclats, fissures, poussière. Comparée à l'or. */
  uTone: { value: new T.Vector3(1, 1, 1) },
};

/** Les mêmes, vues depuis l'autre côté de la glace. */
export const M = {
  uMir: { value: -1 },
  uEye: { value: new T.Vector3() },
};

interface Spec {
  vertex: string;
  fragment: string;
  uniforms?: Record<string, T.IUniform>;
  mirror?: boolean;
  params?: Partial<T.ShaderMaterialParameters>;
}

export function material({ vertex, fragment, uniforms = {}, mirror = false, params = {} }: Spec): T.RawShaderMaterial {
  return new T.RawShaderMaterial({
    glslVersion: T.GLSL3,
    vertexShader: VERTEX_COMMON + vertex,
    fragmentShader: FRAGMENT_HEAD + fragment,
    uniforms: { ...U, ...(mirror ? M : {}), ...uniforms },
    ...(mirror ? { side: T.DoubleSide } : {}),
    ...params,
  });
}

/** Un maillage dessiné tel quel : la caméra passe par nos propres valeurs communes. */
export function mesh(geometry: T.BufferGeometry, mat: T.Material, order = 0): T.Mesh {
  const m = new T.Mesh(geometry, mat);
  m.frustumCulled = false;
  m.matrixAutoUpdate = false;
  m.renderOrder = order;
  return m;
}

export const FULL = 'void main(){ gl_Position=vec4(position.xy,0.,1.); }';
