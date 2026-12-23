import * as T from 'three';
import { Pipeline } from './render/pipeline';
import { M, U } from './render/shared';
import { Flakes } from './scene/flakes';
import { FRAMES, Orbit } from './scene/orbit';
import { forest } from './scene/panorama';
import { World } from './scene/world';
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

const tree = await Tree.load('/models/sapin.bin', { needles: 118_000, mirrorNeedles: 41_000, shadow: 2048 });
tree.bakeShadow(renderer, 2048);
const world = new World(renderer, forest(renderer, tree, 4096), 3072);
const flakes = new Flakes(420);
scene.add(world.group, tree.real, tree.mirror);

const state = { scale: 1, dpr: 1, limit: 64, auto: true, size: null as [number, number] | null };
const size = (): [number, number] => state.size ?? [innerWidth, innerHeight];
const aspect = () => size()[0] / size()[1];
function resize() {
  const [w, h] = size().map((x) => Math.round(x * state.dpr)) as [number, number];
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
  const moving = orbit.update(dt, aspect());
  U.uEye.value.copy(camera.position);
  M.uEye.value.copy(camera.position).setY(-camera.position.y);
  if (moving || pipe.samples < state.limit) {
    pipe.accumulate(scene, camera, moving);
    pipe.glow();
  }
  show();
}

function show() {
  pipe.show(time, camera);
  flakes.material.uniforms.uFall!.value = time;
  flakes.draw(renderer, camera, pipe.depth, pipe.outW, pipe.outH, pipe.lit.uFront.value);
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
      T, U, M, FRAMES, world, flakes, scene, camera, orbit, pipe, tree, state, renderer, resize, step,
      /** Rend une image finie d'un coup, sans attendre la boucle. */
      shot(o: Partial<Orbit> = {}, n = 64, w = 1536, h = 864) {
        state.size = [w, h];
        const k = Math.min(innerWidth / w, innerHeight / h);
        canvas.style.width = `${w * k}px`;
        canvas.style.height = `${h * k}px`;
        Object.assign(orbit, { zoom: 1, angle: 0.5, ...FRAMES.tree }, o);
        Object.assign(orbit, { wantZoom: orbit.zoom });
        resize();
        return this.still(n);
      },
      /** Temps réel d'une image, en millisecondes : on attend que la puce ait fini avant d'arrêter le chrono. */
      bench(moving = false, scale = 1, n = 14, hide: T.Object3D[] = [], w = 1536, h = 864) {
        state.auto = false;
        state.size = [w, h];
        state.scale = scale;
        resize();
        orbit.update(0, aspect());
        const gl = renderer.getContext();
        const px = new Uint8Array(4);
        const sync = () => {
          renderer.setRenderTarget(null);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        };
        hide.forEach((x) => (x.visible = false));
        const t: Record<string, number[]> = { image: [], halo: [], fin: [] };
        for (let i = 0; i < n; i++) {
          if (moving) orbit.angle += 0.004;
          orbit.update(0, aspect());
          U.uEye.value.copy(camera.position);
          M.uEye.value.copy(camera.position).setY(-camera.position.y);
          sync();
          const t0 = performance.now();
          pipe.accumulate(scene, camera, moving);
          sync();
          const t1 = performance.now();
          pipe.glow();
          sync();
          const t2 = performance.now();
          show();
          sync();
          const t3 = performance.now();
          if (i > 2) {
            t.image!.push(t1 - t0);
            t.halo!.push(t2 - t1);
            t.fin!.push(t3 - t2);
          }
        }
        hide.forEach((x) => (x.visible = true));
        state.scale = 1;
        const med = (v: number[]) => +v.sort((p, q) => p - q)[v.length >> 1]!.toFixed(1);
        return { image: med(t.image!), halo: med(t.halo!), fin: med(t.fin!) };
      },
      /** Rend une image et l'enregistre dans .tmp/shots. */
      async save(name: string, o: Partial<Orbit> = {}, n = 64, w = 1536, h = 864) {
        this.shot(o, n, w, h);
        const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.93));
        await fetch(`/__shot?name=${name}`, { method: 'POST', body: blob });
        return name;
      },
      still(n = 48) {
        state.auto = false;
        orbit.update(0, aspect());
        U.uEye.value.copy(camera.position);
        M.uEye.value.copy(camera.position).setY(-camera.position.y);
        pipe.restart();
        for (let i = 0; i < n; i++) pipe.accumulate(scene, camera, false);
        pipe.glow();
        time = 41.3;
        show();
        return renderer.getContext().getError();
      },
    },
  });
}
