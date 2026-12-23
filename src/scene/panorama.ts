import * as T from 'three';
import { halton } from '../render/pipeline';
import { U } from '../render/shared';
import type { Tree } from '../tree/tree';

const VIEWS = 8;
const CELL = [384, 512] as const;

const quadMesh = (geometry: T.BufferGeometry, mat: T.Material) => {
  const m = new T.Mesh(geometry, mat);
  m.frustumCulled = false;
  const s = new T.Scene();
  s.add(m);
  return s;
};
const cam = new T.Camera();

/** Appelée entre deux tranches : la puce se libère, et reçoit la part déjà faite, de 0 à 1. */
export type Breathe = (part: number) => Promise<void>;

/**
 * Photographie notre propre sapin sous huit angles, éclairé par la même lune.
 * Ces images peuplent ensuite toute la lisière : rien à télécharger.
 */
async function portraits(r: T.WebGLRenderer, tree: Tree, breathe: Breathe): Promise<T.WebGLRenderTarget> {
  const [w, h] = CELL;
  const HF = { type: T.HalfFloatType, minFilter: T.LinearFilter, magFilter: T.LinearFilter } as const;
  const shot = new T.WebGLRenderTarget(w, h, { ...HF, count: 2, depthBuffer: true });
  const atlas = new T.WebGLRenderTarget(w * VIEWS, h, { ...HF, depthBuffer: false });
  const samples = 14;
  const add = quadMesh(
    new T.PlaneGeometry(2, 2),
    new T.RawShaderMaterial({
      glslVersion: T.GLSL3,
      depthTest: false,
      depthWrite: false,
      transparent: true,
      blending: T.CustomBlending,
      blendSrc: T.OneFactor,
      blendDst: T.OneFactor,
      uniforms: { a: { value: shot.textures[0] }, k: { value: 1 / samples } },
      vertexShader: 'in vec3 position; out vec2 u; void main(){ u=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: 'precision highp float; in vec2 u; out vec4 o; uniform sampler2D a; uniform float k; void main(){ o=texture(a,u)*k; }',
    }),
  );
  await r.compileAsync(add, cam);
  r.setRenderTarget(atlas);
  r.setClearColor(0, 0);
  r.clear(true, false, false);
  const half = 1.5 * (w / h);
  const view = new T.OrthographicCamera(-half, half, 2.86, -0.14, 0.1, 40);
  for (let v = 0; v < VIEWS; v++) {
    const a = ((v + 0.5) / VIEWS) * Math.PI * 2;
    // Vu depuis le centre du lac : la lisière située à l'angle a est regardée le long de cet angle.
    view.position.set(-Math.cos(a) * 12, 0, -Math.sin(a) * 12);
    view.lookAt(0, 0, 0);
    view.updateMatrixWorld();
    view.updateProjectionMatrix();
    const vp = new T.Matrix4().multiplyMatrices(view.projectionMatrix, view.matrixWorldInverse);
    U.uEye.value.copy(view.position).multiplyScalar(4).setY(3);
    for (let i = 1; i <= samples; i++) {
      U.uVP.value.makeTranslation(((halton(i, 2) - 0.5) * 2) / w, ((halton(i, 3) - 0.5) * 2) / h, 0).multiply(vp);
      U.uJ2.value.set((halton(i, 5) - 0.5) * 0.004, (halton(i, 7) - 0.5) * 0.004);
      r.setRenderTarget(shot);
      r.clear(true, true, false);
      r.render(tree.bare, view);
      atlas.viewport.set(v * w, 0, w, h);
      r.setRenderTarget(atlas);
      r.render(add, cam);
      if (i % 2 === 0) await breathe((v + i / samples) / VIEWS);
    }
  }
  atlas.viewport.set(0, 0, w * VIEWS, h);
  shot.dispose();
  return atlas;
}

export interface Layer {
  /** Distance de la lisière au centre du lac. */
  radius: number;
  height: number;
  texture: T.Texture;
}

/** Compose une lisière complète, tout autour du lac, dans une seule image. */
async function lisiere(r: T.WebGLRenderer, atlas: T.Texture, radius: number, trees: number, tall: [number, number], mist: number, seed: number, width: number): Promise<Layer> {
  let s = seed;
  const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  const height = 7.2;
  const target = new T.WebGLRenderTarget(width, width / 8, { depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter, wrapS: T.RepeatWrapping });
  const list = Array.from({ length: trees }, (_, i) => ({ a: (i + (rnd() - 0.5) * 1.5) / trees, h: tall[0] + (tall[1] - tall[0]) * Math.pow(rnd(), 1.4), d: rnd(), thin: 0.66 + rnd() * 0.34, flip: rnd() < 0.5 ? -1 : 1, y: -0.1 + rnd() * 0.35 })).sort((x, y) => y.d - x.d);
  const g = new T.InstancedBufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute([-1, 0, 0, 1, 0, 0, -1, 1, 0, 1, 1, 0], 3));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  const A: number[] = [];
  const B: number[] = [];
  for (const t of list)
    for (const wrap of [-1, 0, 1]) {
      if (t.a + wrap < -0.05 || t.a + wrap > 1.05) continue;
      const w = (t.h * t.thin * (CELL[0] / CELL[1])) / 2 / (radius * Math.PI * 2);
      A.push(t.a + wrap, t.y / height, w * t.flip, t.h / height);
      B.push(Math.floor((((t.a + 0.5) % 1) + 1) % 1 * VIEWS), t.d, rnd(), 0);
    }
  g.setAttribute('aA', new T.InstancedBufferAttribute(new Float32Array(A), 4));
  g.setAttribute('aB', new T.InstancedBufferAttribute(new Float32Array(B), 4));
  const mat = new T.RawShaderMaterial({
    glslVersion: T.GLSL3,
    side: T.DoubleSide,
    depthTest: false,
    depthWrite: false,
    transparent: true,
    blending: T.CustomBlending,
    blendSrc: T.OneFactor,
    blendDst: T.OneMinusSrcAlphaFactor,
    uniforms: { t: { value: atlas }, uMist: { value: mist } },
    vertexShader: `in vec3 position; in vec4 aA,aB; out vec2 u; out vec2 q; flat out vec2 k;
void main(){ q=position.xy; u=vec2((aB.x+.5+.49*position.x)/${VIEWS}.,position.y); k=aB.yz; gl_Position=vec4((aA.x+position.x*aA.z)*2.-1.,(aA.y+position.y*aA.w)*2.-1.,0.,1.); }`,
    fragmentShader: `precision highp float; in vec2 u; in vec2 q; flat in vec2 k; out vec4 o; uniform sampler2D t; uniform float uMist;
void main(){ vec4 c=texture(t,u); vec3 e=c.rgb*(.20+.22*k.y); vec3 fog=vec3(.021,.038,.084);
  float m=clamp(uMist*(.55+.55*k.x)+.45*exp(-q.y*4.5),0.,.97); e=mix(e,fog*c.a,m); float a=c.a*smoothstep(.02,.20,q.y); o=vec4(sqrt(max(e,0.)/max(c.a,1e-3))*a,a); }`,
  });
  const scene = quadMesh(g, mat);
  await r.compileAsync(scene, cam);
  r.setRenderTarget(target);
  r.setClearColor(0, 0);
  r.clear(true, false, false);
  r.render(scene, cam);
  return { radius, height, texture: target.texture };
}

export async function forest(r: T.WebGLRenderer, tree: Tree, width: number, breathe: Breathe): Promise<Layer[]> {
  const auto = r.autoClear;
  r.autoClear = false;
  const atlas = await portraits(r, tree, breathe);
  const far = await lisiere(r, atlas.texture, 27, 150, [4.2, 7.0], 0.86, 11, width);
  await breathe(1);
  const near = await lisiere(r, atlas.texture, 16.5, 58, [2.4, 5.8], 0.60, 5, width);
  r.setRenderTarget(null);
  atlas.dispose();
  r.autoClear = auto;
  return [far, near];
}
