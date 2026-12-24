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

/** Branches qui se balancent en même temps, au plus. */
export const BENDS = 3;

/** Valeurs communes à tous les objets : une seule mise à jour par image. */
export const U = {
  uVP: { value: new T.Matrix4() },
  uIVP: { value: new T.Matrix4() },
  uFrame: { value: 0 },
  uEye: { value: new T.Vector3() },
  uMir: { value: 1 },
  uThrough: { value: 0 },
  /** De quel côté de la glace on se tient : 0, le lac enneigé sous la lune ; 1, l'autre côté, sans neige ni lune. */
  uSide: { value: 0 },
  uWorld: { value: 0 },
  /** Pendant la traversée, la glace s'efface : 1 quand l'œil est dans son épaisseur. */
  uOpen: { value: 0 },
  /** Neige sur le sapin. */
  uSnow: { value: 1 },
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
  /** Branches qui se balancent : place dans l'image, étendue, puis élan vers le haut, comptés en hauteurs d'image. */
  uBend: { value: Array.from({ length: BENDS }, () => new T.Vector4()) },
  uBends: { value: 0 },
};

/** De combien une branche qui se balance déplace ce point de l'image. */
export const BEND = /* glsl */ `uniform vec4 uBend[${BENDS}]; uniform int uBends;
// Nul au bord de l'image : il n'y a rien à montrer au-delà.
float bend(vec2 u,float aspect){ float w=0.; for(int i=0;i<${BENDS};i++){ if(i>=uBends) break; vec2 d=(u-uBend[i].xy)*vec2(aspect,1.)/uBend[i].z; w+=uBend[i].w*exp(-dot(d,d)); } return w*smoothstep(0.,.08,u.y)*smoothstep(1.,.92,u.y); }
`;

/** Les mêmes, pour ce qui se trouve sous la glace. */
export const M = {
  uMir: { value: -1 },
  uThrough: { value: 0 },
  uSnow: { value: 0 },
  uEye: { value: new T.Vector3() },
  uMoonC: { value: U.uMoonC.value.clone() },
  uAmb: { value: U.uAmb.value.clone() },
};

/** Le lointain vu dans la glace : ciel, forêt et berge. Au repos, c'est le reflet du monde où l'on est ; pendant la traversée, c'est l'autre. */
export const FAR = {
  uThrough: { value: 0 },
  uWorld: { value: 0 },
  uMoonC: { value: U.uMoonC.value.clone() },
  uAmb: { value: U.uAmb.value.clone() },
};

/** Lune et lumière du ciel : la nuit de neige, puis l'autre côté. */
const NIGHTS = [
  { moon: U.uMoonC.value.clone(), sky: U.uAmb.value.clone() },
  { moon: U.uMoonC.value.clone().multiplyScalar(0.14), sky: U.uAmb.value.clone().multiply(new T.Color(0.28, 0.45, 0.38)) },
] as const;

/** Change de côté : la neige et la lune restent dans l'un des deux mondes, celui que la glace garde sous nos pieds. */
export function cross(side: number, open: number) {
  U.uSide.value = U.uWorld.value = side;
  U.uOpen.value = open;
  U.uSnow.value = 1 - side;
  M.uSnow.value = M.uThrough.value = side;
  FAR.uWorld.value = side ? 1 - open : open;
  const light = (to: Pick<typeof U, 'uMoonC' | 'uAmb'>, world: number) => {
    to.uMoonC.value.lerpColors(NIGHTS[0].moon, NIGHTS[1].moon, world);
    to.uAmb.value.lerpColors(NIGHTS[0].sky, NIGHTS[1].sky, world);
  };
  light(U, side);
  light(M, side ? 0 : open);
  light(FAR, FAR.uWorld.value);
}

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
    side: T.DoubleSide, // de l'autre côté, l'image est en miroir : les faces se présentent à l'envers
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
