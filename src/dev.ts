import * as T from 'three';
import { LEVELS } from './render/quality';
import { FRAMES } from './scene/orbit';
import { get, set } from './state';
import type { Sound } from './audio/sound';
import type { Stage } from './stage';

type Look = Partial<Record<'angle' | 'zoom' | 'target' | 'tall' | 'wide' | 'height' | 'roll', number>> & { front?: number; depth?: number; side?: number; open?: number };

/** Outils de mise au point, absents de la version publiée : captures et mesures depuis la console. */
export function install(stage: Stage, sound: Sound) {
  const { pipe, orbit, canvas, renderer } = stage;
  const grab = async (name: string) => {
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.93));
    await fetch(`/__shot?name=${name}`, { method: 'POST', body: blob });
    return name;
  };
  const look = ({ side = 0, open = 0, front = 9, depth = side ? -0.25 : 9, ...o }: Look, w: number, h: number) => {
    stage.auto = false;
    stage.size = [w, h];
    const k = Math.min(innerWidth / w, innerHeight / h);
    canvas.style.width = `${w * k}px`;
    canvas.style.height = `${h * k}px`;
    stage.turnOver(side, open);
    stage.story.side = side;
    Object.assign(orbit, { zoom: 1, angle: -0.45, roll: 0, ...FRAMES.tree, ...o });
    Object.assign(orbit, { wantZoom: orbit.zoom, path: null, lap: null, swell: 0 });
    pipe.lit.uFront.value = front;
    pipe.lit.uBelow.value.set(-9, depth);
    pipe.lit.uSpark.value = 0;
    stage.story.front = front;
    stage.story.depth = depth;
    stage.time = stage.fall = 41.3;
    stage.resize();
    // Autre point de vue : l'image précédente ne doit pas transparaître.
    pipe.restart();
    orbit.update(0, stage.aspect);
    stage.aim();
  };
  const turn = (n: number, moving: boolean, speed = 0) => {
    for (let i = 0; i < n; i++) {
      orbit.angle += speed;
      orbit.update(0, stage.aspect);
      stage.aim();
      stage.draw(moving);
    }
  };
  const end = () => {
    pipe.glow(stage.camera);
    stage.show();
  };
  /** Fait vivre la scène pendant quelques secondes de son temps à elle, même si l'onglet est caché. */
  let clock = 0;
  const run = async (seconds: number, each?: (t: number) => void) => {
    const n = Math.round(seconds * 60);
    const port = new MessageChannel();
    for (let i = 0; i < n; i++) {
      each?.(i / 60);
      stage.step((clock += 1000 / 60));
      if (i % 5 || i > n - 3) continue; // l'image finie doit rester lisible
      await new Promise((done) => {
        port.port1.onmessage = done;
        port.port2.postMessage(0);
      });
    }
  };
  Object.assign(window, {
    app: {
      T, FRAMES, LEVELS, stage, sound, get, set, grab,
      /** Rend une image finie et l'enregistre dans .tmp/shots. */
      async save(name: string, o: Look = {}, n = 64, w = 1536, h = 864) {
        look(o, w, h);
        turn(n, false);
        end();
        return grab(name);
      },
      /** Enregistre l'image vue pendant une rotation, puis juste après l'arrêt. */
      async turn(name: string, o: Look = {}, speed = 0.006, w = 1536, h = 864) {
        look(o, w, h);
        turn(8, false);
        turn(24, true, speed);
        end();
        await grab(`${name}-tourne`);
        turn(4, false);
        end();
        return grab(`${name}-arret`);
      },
      /** Première image de la page, sans flocons ni onde : elle s'affiche pendant que le sapin se charge. */
      async poster() {
        for (const [name, frame, w, h] of [['affiche-large', FRAMES.reveal, 2016, 864], ['affiche-haute', FRAMES.revealHigh, 1088, 1280]] as const) {
          look({ ...frame, front: -1, angle: -0.85 }, w, h);
          turn(96, false);
          pipe.glow(stage.camera);
          pipe.show(stage.time, stage.camera);
          await grab(name);
        }
      },
      level: (i: number) => stage.choose(i),
      /**
       * Temps d'une image sur la puce graphique, en millisecondes.
       * On enchaîne n images sans attendre, sinon la puce ralentit entre deux et la mesure est fausse.
       */
      bench({ moving = false, n = 24, hide = [] as T.Object3D[], w = 1536, h = 864, only = 'tout', o = {} as Look } = {}) {
        look(o, w, h);
        const gl = renderer.getContext();
        const px = new Uint8Array(4);
        const run = (k: number) => {
          for (let i = 0; i < k; i++) {
            if (only === 'tout' || only === 'image') turn(1, moving, moving ? 0.004 : 0);
            if (only === 'tout' || only === 'halo') pipe.glow(stage.camera);
            if (only === 'tout' || only === 'fin') stage.show();
          }
          renderer.setRenderTarget(null);
          gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        };
        hide.forEach((x) => (x.visible = false));
        run(6);
        const t0 = performance.now();
        run(n);
        const t1 = performance.now();
        hide.forEach((x) => (x.visible = true));
        return +((t1 - t0) / n).toFixed(2);
      },
      /** Sapin déjà allumé, à une taille fixe : la scène n'avance ensuite qu'avec run(). */
      async lit(o: Look = {}, w = 1440, h = 810) {
        look({ ...FRAMES.rest, ...o }, w, h);
        stage.story.resume();
        Object.assign(orbit, { ...FRAMES.rest, ...o, path: null });
        Object.assign(stage, { last: (clock = performance.now()) });
        await run(1);
      },
      run,
      /** Rejoue l'allumage image par image et enregistre quelques instants. */
      async film(name: string, at: number[], o: Look = {}, w = 1536, h = 864) {
        look({ ...FRAMES.opening, front: -1, ...o }, w, h);
        turn(48, false);
        stage.story.again();
        const p = { x: 0, z: 0 };
        const e = stage.camera.position;
        const k = 2.75 / (e.y + 2.75);
        p.x = e.x * k;
        p.z = e.z * k;
        stage.crack.aim(p.x, p.z, 7);
        let t = 0;
        let now = performance.now();
        const orbitGlide = orbit.glide;
        orbit.glide = () => {};
        Object.assign(stage, { last: now, limit: 0 });
        stage.story.press();
        for (const stop of at) {
          for (; t < stop; t += 1 / 60) {
            now += 1000 / 60;
            if (t >= 2.6) stage.story.release();
            stage.step(now);
          }
          await grab(`${name}-${stop.toFixed(1).replace('.', '_')}`);
        }
        orbit.glide = orbitGlide;
        stage.limit = 64;
      },
    },
  });
}
