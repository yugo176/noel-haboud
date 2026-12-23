import * as T from 'three';
import { NOISE } from '../render/glsl';
import { U } from '../render/shared';

const GOLD = 'min(vec3(1.,.70,.32)*uTone,1.1)';

/** Petit tirage au sort répétable. */
const dice = (seed: number) => {
  let s = seed >>> 0;
  return () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
};

type P = [number, number];

/** Ligne brisée entre deux points : on casse chaque segment en deux, en décalant le milieu. */
function jag(a: P, b: P, amount: number, levels: number, rnd: () => number): P[] {
  let line: P[] = [a, b];
  let k = amount;
  for (let l = 0; l < levels; l++) {
    const next: P[] = [line[0]!];
    for (let i = 1; i < line.length; i++) {
      const [p, q] = [line[i - 1]!, line[i]!];
      const d = (rnd() - 0.5) * 2 * k;
      const len = Math.hypot(q[0] - p[0], q[1] - p[1]) || 1;
      next.push([(p[0] + q[0]) / 2 - ((q[1] - p[1]) / len) * d, (p[1] + q[1]) / 2 + ((q[0] - p[0]) / len) * d], q);
    }
    line = next;
    k *= 0.52;
  }
  return line;
}

/**
 * La fissure dorée : elle part du doigt et court sur la glace jusqu'au sapin.
 * Dessinée par-dessus l'image finie, elle peut avancer sans rien recalculer.
 */
export class Crack {
  readonly scene = new T.Scene();
  private camera = new T.Camera();
  private line: T.Mesh;
  private ring: T.Mesh;
  private wave: T.Mesh;
  private uniforms = {
    uCam: { value: new T.Matrix4() },
    uEye: U.uEye,
    uTone: U.uTone,
    uDepth: { value: null as T.Texture | null },
    uSize: { value: new T.Vector2() },
    /** Longueur parcourue, éclat, puis onde d'invitation. */
    uGrow: { value: 0 },
    uGold: { value: 0 },
    uTime: { value: 0 },
    uPx: { value: 0.002 },
    uSpot: { value: new T.Vector3(0, 0, 3) },
    uRing: { value: new T.Vector2(0, 0) },
    /** Onde dorée qui court dans les fissures du lac : rayon, puis force. */
    uWave: { value: new T.Vector2(0, 0) },
    uIce: { value: null as T.Texture | null },
  };

  constructor() {
    const common = {
      glslVersion: T.GLSL3,
      depthTest: false,
      depthWrite: false,
      side: T.DoubleSide,
      transparent: true,
      blending: T.CustomBlending,
      blendEquation: T.MaxEquation,
      blendSrc: T.OneFactor,
      blendDst: T.OneFactor,
      uniforms: this.uniforms,
    } as const;
    const hidden = 'if(textureLod(uDepth,gl_FragCoord.xy/uSize,0.).r<gl_FragCoord.z-2e-5) discard;';
    const head = 'precision highp float; precision highp sampler2D; uniform sampler2D uDepth; uniform vec2 uSize; uniform float uGrow,uGold,uTime,uPx; uniform vec2 uRing; uniform vec3 uTone; out vec4 o;\n';
    const line = new T.RawShaderMaterial({
      ...common,
      vertexShader: `precision highp float; in vec3 aP; in vec3 aN; uniform mat4 uCam; uniform vec3 uEye; uniform float uPx; out vec2 q; out float vS; flat out float vK; out float vD;
void main(){ q=vec2(aN.z,0.); vS=aP.z; vec3 w=vec3(aP.x,.004,aP.y); vD=length(uEye-w); vK=1.; w.xz+=aN.xy*.16; gl_Position=uCam*vec4(w,1.); }`,
      fragmentShader: `${head}in vec2 q; in float vS; flat in float vK; in float vD;
void main(){ ${hidden} float d=abs(q.x)*.16,tip=uGrow-vS; if(tip<0.) discard; float thin=max(.0036,uPx*vD*1.05);
  float near=exp(-tip*7.),core=smoothstep(thin*1.5,thin*.2,d),glow=.42*exp(-d*70.)+.17*exp(-d*20.); float a=uGold*(core*1.25+glow*(1.+1.4*near))*smoothstep(0.,.012,tip)*smoothstep(1.,.75,abs(q.x));
  o=vec4(${GOLD}*a+vec3(.5,.45,.35)*core*uGold*near,1.); }`,
    });
    this.line = new T.Mesh(new T.BufferGeometry(), line);
    const ring = new T.RawShaderMaterial({
      ...common,
      vertexShader: 'precision highp float; in vec3 position; uniform mat4 uCam; uniform vec3 uSpot; out vec2 q; void main(){ q=position.xz; gl_Position=uCam*vec4(uSpot+vec3(position.x,.004,position.z)*.55,1.); }',
      fragmentShader: `${head}in vec2 q;
void main(){ ${hidden} float r=length(q); if(r>1.) discard; float w=uRing.x,y=(r-w*.92)*16.,a=exp(-y*y)*(1.-w)*w*3.2+exp(-r*r*34.)*.55*(.7+.3*sin(uTime*2.1)); o=vec4(${GOLD}*a*uRing.y*smoothstep(1.,.8,r),1.); }`,
    });
    const quad = new T.PlaneGeometry(2, 2);
    quad.rotateX(-Math.PI / 2);
    this.ring = new T.Mesh(quad, ring);
    const wave = new T.RawShaderMaterial({
      ...common,
      // L'or recouvre le bleu au lieu de s'y ajouter : pas de reflet mauve.
      blendEquation: T.AddEquation,
      blendDst: T.OneMinusSrcAlphaFactor,
      vertexShader: 'precision highp float; in vec3 position; uniform mat4 uCam; out vec2 q; void main(){ q=position.xz*15.; gl_Position=uCam*vec4(q.x,.004,q.y,1.); }',
      fragmentShader: `${head}in vec2 q; uniform vec2 uWave; uniform vec3 uEye; uniform sampler2D uIce; ${NOISE}
void main(){ float r=length(q),d=r-uWave.x; if(d>1.6||r>14.5) discard; ${hidden} vec4 b=texture(uIce,q/29.+.5);
  // Même tracé que les fissures du lac, un peu plus large : le trait ne se coupe jamais.
  float w=max(.0075,.0010+.0012*length(uEye-vec3(q.x,0.,q.y))); vec2 m=max(vec2(0.),b.rg*.12-.0050);
  // L'or ne remplit pas tout : certaines fissures le gardent, d'autres le laissent passer.
  float some=n2(q*.9+7.),big=mix(.30,1.,smoothstep(.15,.65,some)),fine=.50*smoothstep(.45,.80,some);
  float line=big*(1.-smoothstep(0.,w,m.x))+fine*(1.-smoothstep(0.,w,m.y)),glow=big*exp(-m.x*34.)*.34+fine*exp(-m.y*46.)*.20;
  float crest=exp(-d*d*1.5),trail=smoothstep(.6,-.8,d)*exp(d*.30);
  float a=uWave.y*((line+glow)*(crest+.55*trail)+b.a*.14*crest+.04*crest)*smoothstep(1.1,2.4,r)*smoothstep(14.5,11.,r); a=min(a,1.3); o=vec4(${GOLD}*a,min(1.,a*.9)); }`,
    });
    this.wave = new T.Mesh(quad, wave);
    for (const m of [this.line, this.ring, this.wave]) {
      m.frustumCulled = false;
      this.scene.add(m);
    }
    this.line.visible = this.wave.visible = false;
  }

  /** Le lac répond à l'étoile : t secondes après son allumage, l'onde a parcouru ses fissures. */
  answer(t: number, ice: T.Texture) {
    this.wave.visible = t > 0 && t < 9;
    this.uniforms.uIce.value = ice;
    this.uniforms.uWave.value.set(1.1 + 4.3 * t, Math.min(1, t * 5) * Math.exp(-Math.max(0, t - 1.8) * 0.62));
  }

  /** Trace une nouvelle fissure depuis un point du lac jusqu'au bord de l'îlot. */
  aim(x: number, z: number, seed: number) {
    const rnd = dice(seed);
    const r = Math.max(Math.hypot(x, z), 1.9);
    const [ux, uz] = [x / Math.hypot(x, z), z / Math.hypot(x, z)];
    const main = jag([ux * r, uz * r], [ux * 1.1, uz * 1.1], (r - 1.1) * 0.12, 6, rnd);
    const pos: number[] = [];
    const nor: number[] = [];
    const idx: number[] = [];
    const ribbon = (line: P[], s0: number, s1: number) => {
      const n = line.length - 1;
      line.forEach((p, i) => {
        const [a, b] = [line[Math.max(0, i - 1)]!, line[Math.min(n, i + 1)]!];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
        const [nx, nz] = [-(b[1] - a[1]) / l, (b[0] - a[0]) / l];
        for (const s of [-1, 1]) {
          pos.push(p[0], p[1], s0 + ((s1 - s0) * i) / n);
          nor.push(nx * s, nz * s, s);
        }
        const o = pos.length / 3 - 2;
        if (i) idx.push(o - 2, o - 1, o, o - 1, o + 1, o);
      });
    };
    ribbon(main, 0, 1);
    for (let k = 0; k < 13; k++) {
      const i = Math.floor((0.05 + 0.88 * rnd()) * (main.length - 2));
      const [p, q] = [main[i]!, main[i + 2]!];
      const a = Math.atan2(q[1] - p[1], q[0] - p[0]) + (rnd() < 0.5 ? -1 : 1) * (0.45 + 0.7 * rnd());
      const len = (0.16 + 0.55 * rnd() * rnd()) * Math.min(1.4, r / 3);
      const s = i / (main.length - 1);
      ribbon(jag(p, [p[0] + Math.cos(a) * len, p[1] + Math.sin(a) * len], len * 0.12, 4, rnd), s + 0.02, Math.min(1.25, s + 0.14 + len * 0.25));
    }
    const g = new T.BufferGeometry();
    g.setAttribute('aP', new T.Float32BufferAttribute(pos, 3));
    g.setAttribute('aN', new T.Float32BufferAttribute(nor, 3));
    g.setIndex(idx);
    this.line.geometry.dispose();
    this.line.geometry = g;
    this.uniforms.uSpot.value.set(ux * r, 0, uz * r);
  }

  /** Place l'onde qui invite à poser le doigt. */
  invite(x: number, z: number) {
    this.uniforms.uSpot.value.set(x, 0, z);
  }

  /** grow : longueur, de 0 à 1,3. gold : éclat. ring : phase de l'onde, puis sa force. */
  draw(r: T.WebGLRenderer, camera: T.PerspectiveCamera, depth: T.Texture, w: number, h: number, time: number, grow: number, gold: number, ring: P) {
    this.line.visible = gold > 0.01 && grow > 0.001;
    this.ring.visible = ring[1] > 0.01;
    if (!this.line.visible && !this.ring.visible && !this.wave.visible) return;
    const u = this.uniforms;
    u.uCam.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uDepth.value = depth;
    u.uSize.value.set(w, h);
    u.uTime.value = time;
    u.uGrow.value = grow;
    u.uGold.value = gold;
    u.uRing.value.set(ring[0], ring[1]);
    u.uPx.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / h;
    r.setRenderTarget(null);
    r.render(this.scene, this.camera);
  }
}
