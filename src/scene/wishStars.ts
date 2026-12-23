import * as T from 'three';
import { U } from '../render/shared';
import { get, on, type Wish } from '../state';
import { FRAMES } from './orbit';

const MANY = 150; // au-delà, les plus anciens restent au fond du lac
const VAULT = 100; // rayon du ciel, en mètres
const RISE = 2.7; // secondes pour monter de la glace jusqu'au ciel
const FALL = 1.35; // et pour en redescendre
const TREE = 2.9; // hauteur du sapin avec son étoile
const BIG = 1.5; // sur un téléphone, l'image est petite : une étoile à toucher y prend plus de place
const TAU = Math.PI * 2;
/** Vert et bleu de chaque teinte, le rouge étant au plus fort : de l'ambre au champagne. */
const TINTS: [number, number][] = [[0.6, 0.24], [0.66, 0.3], [0.72, 0.38], [0.8, 0.5], [0.58, 0.3]];

const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));
const wrap = (a: number) => a - TAU * Math.round(a / TAU);

/** Des tirages propres à chaque vœu : son étoile est la même à chaque visite. */
function rolls(id: string): () => number {
  let s = 2166136261;
  for (const c of id) s = Math.imul(s ^ c.codePointAt(0)!, 16777619);
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
}
function dice(id: string): [number, number, number, number] {
  const roll = rolls(id);
  return [roll(), roll(), roll(), roll()];
}

interface Star {
  wish: Wish;
  dice: [number, number, number, number];
  /** Sa place dans le ciel, et le point de la glace d'où elle est partie. */
  home: T.Vector3;
  from: T.Vector3;
  /** Direction, depuis l'axe du regard, et hauteur. */
  spot: [number, number] | null;
  /** Secondes à attendre avant de partir, puis part du chemin accomplie. */
  wait: number;
  up: number;
  on: number;
  /** De 0 à 1 quand on lit ce vœu, un peu moins sous la souris. De 1 à 0 quand il vient d'être confié. */
  read: number;
  fresh: number;
  glow: number;
  head: T.Vector3;
  tail: T.Vector3;
}

/** De l'autre côté de la glace, chaque vœu est une étoile : il monte du lac, et prend sa place dans le ciel. */
export class WishStars {
  private stars: Star[] = [];
  private clock = 0;
  private side = 0;
  private hush = 0;
  private mouse: [number, number] | null = null;
  private over: Wish | null = null;
  private calm = matchMedia('(prefers-reduced-motion: reduce)');
  private finger = matchMedia('(pointer: coarse)');
  readonly scene = new T.Scene();
  private flat = new T.Camera();
  private ready = false;
  private list = (n: number) => new T.InstancedBufferAttribute(new Float32Array(MANY * 2 * n), n).setUsage(T.DynamicDrawUsage);
  /** Écran en hauteur : peu de ciel de chaque côté du sapin, et des boutons dans les deux coins du haut. */
  private get slender() {
    return this.camera.aspect < 0.85;
  }
  private at = { aH: this.list(4), aT: this.list(4), aC: this.list(4) };
  private geometry = new T.InstancedBufferGeometry();
  private uniforms = {
    uCam: { value: new T.Matrix4() },
    uEye: U.uEye,
    uDepth: { value: null as T.Texture | null },
    uSize: { value: new T.Vector2() },
  };
  /** D'où part un vœu : l'endroit du lac où sa lueur dérivait. */
  origin: (id: string) => [number, number] | null = () => null;

  constructor(private canvas: HTMLCanvasElement, private camera: T.PerspectiveCamera) {
    const g = this.geometry;
    g.setAttribute('aQ', new T.Float32BufferAttribute([-1, -1, 1, -1, -1, 1, 1, 1], 2));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    for (const [name, list] of Object.entries(this.at)) g.setAttribute(name, list);
    const m = new T.Mesh(
      g,
      new T.RawShaderMaterial({
        glslVersion: T.GLSL3,
        depthTest: false,
        depthWrite: false,
        side: T.DoubleSide,
        transparent: true,
        blending: T.CustomBlending,
        blendSrc: T.OneFactor,
        blendDst: T.OneMinusSrcAlphaFactor,
        uniforms: this.uniforms,
        // aH : tête et éclat. aT : bout de la traînée, et grosseur. aC : teinte, éclat en croix, puis 1 dans le ciel et -1 dans la glace.
        vertexShader: /* glsl */ `precision highp float; precision highp sampler2D;
in vec2 aQ; in vec4 aH,aT,aC; uniform mat4 uCam; uniform vec2 uSize; uniform sampler2D uDepth; flat out vec2 vH,vT; flat out vec3 vL; flat out vec2 vC;
void main(){ gl_Position=vec4(2.,2.,2.,1.); vec4 h=uCam*vec4(aH.xyz,1.),t=uCam*vec4(aT.xyz,1.); if(aH.w<=.003||h.w<=0.||t.w<=0.) return;
  // Cachée par le sapin ou la forêt ? Cinq mesures, pour qu'elle s'efface doucement.
  float z=h.z/h.w*.5+.5,see=0.; vec2 s=h.xy/h.w*.5+.5; for(int i=0;i<5;i++){ vec2 o=i==0?vec2(0.):vec2(i<3?float(i*2-3):0.,i>2?float(i*2-7):0.)*2.; see+=step(z,textureLod(uDepth,s+o/uSize,0.).r); } if(see<=0.) return;
  vH=s*uSize; vT=(t.xy/t.w*.5+.5)*uSize; vec2 w=vT-vH; float l=length(w),most=uSize.y*.11; if(l>most) vT=vH+w*(most/l); vL=vec3(aH.w*see*.2,aT.w*uSize.y,aC.z); vC=aC.xy;
  float R=vL.y*15.; vec2 lo=min(vH,vT)-R,hi=max(vH,vT)+R; gl_Position=vec4(mix(lo,hi,aQ*.5+.5)/uSize*2.-1.,0.,1.); }`,
        fragmentShader: /* glsl */ `precision highp float; flat in vec2 vH,vT; flat in vec3 vL; flat in vec2 vC; out vec4 o;
void main(){ vec2 e=gl_FragCoord.xy-vH,k=e/vL.y; float halo=max(0.,1.-dot(k,k)/200.); halo*=halo; if(vL.z<0.) k.y*=.42; float d=dot(k,k);
  float a=(4.5/(1.+d*d*.55)+.30*halo/(1.+d*.35))*(vL.z<0.?.6:1.);
  // Un éclat en croix, fin comme un cheveu.
  vec2 q=abs(k); if(vL.z>0.) a+=vL.z*(exp(-q.x*2.6)*exp(-q.y*.34)+exp(-q.y*2.6)*exp(-q.x*.34))*halo*1.3;
  // Le fil de lumière qu'elle laisse en montant.
  vec2 w=vT-vH; float l=dot(w,w); if(l>9.){ float t=dot(e,w)/l; if(t>0.&&t<1.){ vec2 n=(e-w*t)/vL.y; a+=(1.-t)*(1.-t)*exp(-dot(n,n)*2.2)*.75; } }
  a*=vL.x; vec3 c=mix(vec3(1.,.46,.12),vec3(1.,vC),min(1.,a*2.))*a*1.5; c=sqrt(c*(2.51*c+.03)/(c*(2.43*c+.59)+.14));
  c=max(vec3(0.),c+(fract(52.9829189*fract(dot(gl_FragCoord.xy+19.,vec2(.06711056,.00583715))))-.5)/255.); if(c.r<.006) discard; o=vec4(c,min(1.,c.r*.8)); }`,
      }),
    );
    m.frustumCulled = false;
    this.scene.add(m);
    on('voeux', (wishes) => this.keep(wishes));
    // Les places se choisissent au départ, tant que l'image ne bouge pas encore.
    on('passage', (yes) => yes && !this.side && this.settle(this.stars));
    // Celui que le visiteur vient d'écrire part le premier, et brille plus que les autres.
    on('confie', (wish) => {
      const s = wish && this.stars.find((x) => x.wish.id === wish.id);
      if (s && this.side) Object.assign(s, { fresh: 1, wait: 0, up: 0, on: 0 });
    });
    canvas.addEventListener('pointermove', (e) => (this.mouse = e.pointerType === 'mouse' && !e.buttons ? [e.clientX, e.clientY] : null));
    canvas.addEventListener('pointerleave', () => (this.mouse = null));
  }

  /** La liste a changé : chaque vœu déjà là garde son étoile. Les nouveaux montent du lac, l'un après l'autre. */
  private keep(wishes: Wish[]) {
    const known = new Map(this.stars.map((s) => [s.wish.id, s]));
    let late = 0;
    this.stars = wishes.slice(0, MANY).map((wish) => known.get(wish.id) ?? {
      wish, dice: dice(wish.id), home: new T.Vector3(), from: new T.Vector3(), spot: null, wait: 0.3 + 0.35 * late++, up: 0, on: 0, read: 0, fresh: 0, glow: 0, head: new T.Vector3(), tail: new T.Vector3(),
    });
    if (this.side) this.settle(this.stars.filter((s) => !known.has(s.wish.id)));
  }

  /** Donne à chacune sa place. Les plus récentes sont devant les yeux de celui qui arrive ; les autres, tout autour du lac. */
  private settle(some: Star[]) {
    const { x, z } = this.camera.position;
    const facing = Math.atan2(x, z);
    const { target, tall, wide, height } = FRAMES.other;
    const half = Math.tan((34 * Math.PI) / 360);
    const need = Math.max(tall / half, wide / (half * this.camera.aspect));
    const far = Math.min(need, 11.4);
    const eye = new T.Vector3(Math.sin(facing) * far, height, Math.cos(facing) * far);
    const slender = this.slender;
    const broad = Math.atan((need * half * this.camera.aspect) / far) * (slender ? 0.74 : 0.86);
    const top = Math.atan((target + need * half * (slender ? 0.8 : 1) - height) / far) - (slender ? 0 : 0.03);
    const front = slender ? 6 : 11;
    for (const s of some) s.spot = null;
    // Des tableaux de nombres, et rien d'autre : avec 150 vœux, un téléphone fait ce calcul des centaines de milliers de fois.
    const [azs, els] = [new Float64Array(this.stars.length), new Float64Array(this.stars.length)];
    let placed = 0;
    for (const { spot } of this.stars) if (spot) [azs[placed], els[placed++]] = spot;
    for (const s of some) {
      const i = this.stars.indexOf(s);
      const [, b, c] = s.dice;
      const roll = rolls(`${s.wish.id}*`);
      let [turn, rise, most] = [0, 0, -1];
      // Vingt places tirées au sort : on garde la plus éloignée des autres étoiles. Comme un vrai ciel, sans alignement.
      for (let k = 0; k < 20; k++) {
        const [u, v] = [roll() * 2 - 1, roll()];
        let el = lerp(0.18, 0.62, v * v);
        let az = u * Math.PI;
        if (i < front) {
          // Les premières : de chaque côté du sapin, au-dessus de la forêt, sans sortir de l'image.
          el = lerp(slender ? 0.165 : 0.175, top, v);
          const slim = Math.max(0, 1 - (height + far * Math.tan(el)) / TREE);
          az = Math.sign(u) * lerp(Math.atan((0.98 * slim) / far) + 0.045, broad, Math.abs(u));
        }
        let free = 81;
        for (let j = 0; j < placed; j++) {
          const da = wrap(azs[j]! - az);
          const de = (els[j]! - el) * 1.6;
          const d = da * da + de * de;
          if (d < free) free = d;
        }
        if (free > most) [turn, rise, most] = [az, el, free];
      }
      s.spot = [turn, rise];
      azs[placed] = turn;
      els[placed++] = rise;
      const az = facing + Math.PI + turn;
      s.home.set(Math.sin(az) * Math.cos(rise), Math.sin(rise), Math.cos(az) * Math.cos(rise)).multiplyScalar(VAULT).add(eye);
      const at = this.origin(s.wish.id);
      const r = 2.6 + 2.6 * b;
      if (at) s.from.set(at[0], 0, at[1]);
      else s.from.set(Math.sin(facing - turn * 2.2) * r, 0, Math.cos(facing - turn * 2.2) * r + 0.4 * (c - 0.5));
    }
  }

  /** Un point du chemin entre la glace et le ciel, vu d'ici : la direction change en douceur, puis l'étoile s'éloigne. */
  private path(s: Star, k: number, out: T.Vector3) {
    const eye = this.camera.position;
    const [a, b] = [s.from.clone().sub(eye), s.home.clone().sub(eye)];
    const flat = (v: T.Vector3) => Math.hypot(v.x, v.z);
    const az0 = Math.atan2(a.x, a.z);
    const e = ease(k);
    const az = az0 + wrap(Math.atan2(b.x, b.z) - az0) * lerp(e, e * e, 0.5) + 0.035 * Math.sin(k * 5 + s.dice[2] * TAU) * Math.sin(Math.PI * Math.min(1, k * 1.1));
    const el = lerp(Math.atan2(a.y, flat(a)), Math.atan2(b.y, flat(b)), ease(Math.min(1, k / 0.9)));
    const near = a.length();
    const far = k > 0.78 ? near * Math.pow(b.length() / near, ease((k - 0.78) / 0.22)) : near;
    return out.set(Math.sin(az) * Math.cos(el), Math.sin(el), Math.cos(az) * Math.cos(el)).multiplyScalar(far).add(eye);
  }

  /** side : de quel côté de la glace on est. back : on est en train de repartir vers la neige. */
  update(dt: number, side: number, back: boolean) {
    const before = Math.floor(this.clock * 10);
    this.clock += dt;
    const calm = this.calm.matches;
    if (side !== this.side) {
      this.side = side;
      if (this.over) this.canvas.style.cursor = '';
      this.over = null;
      if (side) {
        this.settle(this.stars.filter((s) => !s.spot));
        // Elles partent l'une après l'autre, les plus récentes d'abord.
        this.stars.forEach((s, i) => Object.assign(s, { up: calm ? 1 : 0, on: 0, wait: 0.05 + (1.9 * i) / Math.max(8, this.stars.length) }));
      }
    }
    if (!side) return;
    if (Math.floor(this.clock * 10) > before) this.hover();
    const reading = get('voeu')?.id;
    const near = (x: number, to: number, speed = 3) => x + (to - x) * (1 - Math.exp(-dt * speed));
    this.hush = near(this.hush, reading ? 1 : 0);
    for (const s of this.stars) {
      const [a, b, c, d] = s.dice;
      if (back) {
        s.on = calm ? Math.max(0, s.on - dt * 2) : s.on;
        s.up = calm ? s.up : Math.max(0, s.up - dt / (FALL * (0.8 + 0.3 * a)));
        if (s.up <= 0) s.on = Math.max(0, s.on - dt * 5);
      } else if ((s.wait -= dt) <= 0) {
        s.up = Math.min(1, s.up + dt / (RISE * (0.9 + 0.35 * b)));
        s.on = Math.min(1, s.on + dt * (calm ? 0.8 : 2.4));
      }
      s.read = near(s.read, s.wish.id === reading ? 1 : s.wish === this.over ? 0.4 : 0, 5);
      if (s.up >= 1) s.fresh = near(s.fresh, 0, 0.35);
      if (s.on <= 0) {
        s.glow = 0;
        continue;
      }
      const lag = back ? -0.16 : 0.11;
      this.path(s, s.up, s.head);
      this.path(s, s.up >= 1 ? 1 : clamp(s.up - lag), s.tail);
      // Elle respire, chacune à son rythme, et s'avive en arrivant à sa place.
      const breath = 0.86 + 0.16 * Math.sin(this.clock * (0.8 + 0.7 * c) + d * TAU);
      const land = Math.max(0, 1 - Math.abs(s.up - 0.97) * 14) * (back ? 0 : 0.9);
      s.glow = ease(s.on) * (0.62 + 0.38 * a) * breath * (1 + land + 1.1 * s.read + 1.2 * s.fresh) * (1 - 0.5 * this.hush * (1 - s.read));
    }
  }

  draw(r: T.WebGLRenderer, depth: T.Texture, w: number, h: number, open: number) {
    const blank = !this.ready; // premier tracé à blanc : la puce prépare le dessin avant qu'on en ait besoin
    this.ready = true;
    if (!this.side && !blank) return;
    const { aH, aT, aC } = this.at;
    const slender = this.slender;
    let n = 0;
    for (const s of this.stars) {
      if (s.glow < 0.004) continue;
      const [a, , c, d] = s.dice;
      const glint = Math.pow(0.5 + 0.5 * Math.sin(this.clock * (0.45 + 0.4 * c) + d * TAU), 18);
      const size = (0.00165 + 0.0007 * a) * (1 + 0.55 * s.read + 0.5 * s.fresh) * (s.up < 1 ? 0.85 : 1) * (slender ? BIG : 1);
      const tint = TINTS[Math.floor(c * TINTS.length)]!;
      const cross = (slender ? 0.28 : 0.14) + 0.5 * glint + 0.5 * s.read + 0.6 * s.fresh;
      aH.setXYZW(n, s.head.x, s.head.y, s.head.z, s.glow);
      aT.setXYZW(n, s.tail.x, s.tail.y, s.tail.z, size);
      aC.setXYZW(n++, tint[0], tint[1], cross, 1);
      // Son reflet dans la glace noire : plus pâle, un peu étiré.
      aH.setXYZW(n, s.head.x, -s.head.y, s.head.z, s.glow * 0.34 * (1 - open) * ease(s.up * 2));
      aT.setXYZW(n, s.tail.x, -s.tail.y, s.tail.z, size * 1.1);
      aC.setXYZW(n++, tint[0], tint[1], -1, -1);
    }
    if (!n && !blank) return;
    for (const list of [aH, aT, aC]) list.needsUpdate = true;
    this.geometry.instanceCount = Math.max(1, n);
    const u = this.uniforms;
    u.uCam.value.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    u.uDepth.value = depth;
    u.uSize.value.set(w, h);
    r.setRenderTarget(null);
    r.render(this.scene, this.flat);
  }

  /** Le vœu sous le doigt : on peut toucher l'étoile, ou son reflet. reach : à combien de pixels on la cherche. */
  pick(x: number, y: number, reach = this.finger.matches ? 38 : 26): Wish | null {
    if (!this.side || get('passage')) return null;
    const rect = this.canvas.getBoundingClientRect();
    const p = new T.Vector3();
    let best: Wish | null = null;
    for (const s of this.stars) {
      if (s.up < 0.95 || s.on < 0.5 || this.behind(s.head)) continue;
      for (const way of [1, -1]) {
        p.set(s.head.x, s.head.y * way, s.head.z).project(this.camera);
        const d = Math.hypot(rect.left + (p.x * 0.5 + 0.5) * rect.width - x, rect.top + (0.5 - p.y * 0.5) * rect.height - y) * (way > 0 ? 1 : 1.3);
        if (d < reach && Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z < 1) [best, reach] = [s.wish, d];
      }
    }
    return best;
  }

  /** Le sapin cache-t-il ce point du ciel ? */
  private behind(at: T.Vector3) {
    const eye = this.camera.position;
    const d = at.clone().sub(eye);
    const k = -(eye.x * d.x + eye.z * d.z) / (d.x * d.x + d.z * d.z);
    if (k < 0) return false;
    const y = eye.y + d.y * k;
    return y < TREE && Math.hypot(eye.x + d.x * k, eye.z + d.z * k) < 0.98 * (1 - y / TREE) + 0.06;
  }

  /** La souris passe sur une étoile : le curseur le dit, et elle s'avive. */
  private hover() {
    const over = this.mouse && this.pick(...this.mouse);
    if (over === this.over) return;
    this.over = over;
    this.canvas.style.cursor = over ? 'pointer' : '';
  }
}
