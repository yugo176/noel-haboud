import * as T from 'three';
import { Pipeline } from './render/pipeline';
import { M, mesh, material, U } from './render/shared';
import { Orbit } from './scene/orbit';
import { Tree } from './tree/tree';

const canvas = document.querySelector<HTMLCanvasElement>('#scene')!;
const renderer = new T.WebGLRenderer({ canvas, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
renderer.autoClear = false;
renderer.outputColorSpace = T.LinearSRGBColorSpace;
renderer.toneMapping = T.NoToneMapping;

const scene = new T.Scene();
const camera = new T.PerspectiveCamera(34, 1, 0.05, 120);
const orbit = new Orbit(camera);
const pipe = new Pipeline(renderer);

// Fond provisoire, le temps de juger le sapin seul.
scene.add(
  mesh(
    new T.PlaneGeometry(2, 2),
    material({
      vertex: 'in vec3 position; out vec2 u; void main(){ u=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }',
      fragment: 'in vec2 u; void main(){ put(mix(vec3(.034,.060,.125),vec3(.003,.007,.026),smoothstep(.40,1.,u.y)),vec3(0.)); }',
      params: { depthTest: false, depthWrite: false },
    }),
    -5,
  ),
);

const tree = await Tree.load('/models/sapin.bin', { needles: 118_000, mirrorNeedles: 35_000, shadow: 2048 });
tree.bakeShadow(renderer, 2048);
scene.add(tree.real, tree.mirror);

const state = { scale: 1, dpr: 1, limit: 64, auto: true };
function resize() {
  const w = Math.round(innerWidth * state.dpr);
  const h = Math.round(innerHeight * state.dpr);
  pipe.resize(w, h, state.scale);
}
addEventListener('resize', resize);
resize();

let last = performance.now();
let time = 0;
function step(now: number) {
  const dt = Math.min(0.05, (now - last) / 1000);
  last = now;
  time += dt;
  const moving = orbit.update(dt, innerWidth / innerHeight);
  U.uEye.value.copy(camera.position);
  M.uEye.value.copy(camera.position).setY(-camera.position.y);
  if (moving || pipe.samples < state.limit) {
    pipe.accumulate(scene, camera, moving);
    pipe.glow();
  }
  pipe.show(time, camera);
}
function loop(now: number) {
  if (state.auto) step(now);
  requestAnimationFrame(loop);
}
requestAnimationFrame(loop);

/** Accès de mise au point, absent de la version publiée. */
if (import.meta.env.DEV) {
  Object.assign(window, {
    app: {
      T, U, M, scene, camera, orbit, pipe, tree, state, renderer, resize, step,
      /** Rend une image finie d'un coup, sans attendre la boucle. */
      still(n = 48) {
        state.auto = false;
        orbit.update(0, innerWidth / innerHeight);
        U.uEye.value.copy(camera.position);
        M.uEye.value.copy(camera.position).setY(-camera.position.y);
        pipe.restart();
        for (let i = 0; i < n; i++) pipe.accumulate(scene, camera, false);
        pipe.glow();
        pipe.show(1.3, camera);
        return renderer.getContext().getError();
      },
    },
  });
}
