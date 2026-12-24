import * as T from 'three';
import { NOISE } from '../render/glsl';
import { DEVELOPED, type Pipeline } from '../render/pipeline';
import { material } from '../render/shared';
import { BALL, DROP, GILT, lampsNear, tintOf, type Baubles, type Tint } from './baubles';
import { Cover } from './cover';
import type { TreeFile } from './data';
import type { Hung } from '../gift';
import type { Palette } from './palettes';
import { sway } from './powder';

/** Durées, en secondes : sous la glace, dans l'air, puis le balancement au bout de la branche. */
const TIME = { under: 0.8, air: 1.35, swing: 2.4, fade: 0.3, fall: 0.95, sink: 0.7 };
/** Boules qui flottent sous la glace pendant qu'on décore : place en largeur, puis distance au tronc. Le reflet reste dégagé, et les mots de gauche aussi. */
const WAITING: [side: number, out: number][] = [[-0.52, 2.72], [0.56, 3.3], [0.79, 2.68], [1, 3.12], [0.4, 4], [0.8, 4.1]];
/** Sur un écran en hauteur : près de l'îlot, au-dessus de la rangée des palettes. */
const WAITING_HIGH: typeof WAITING = [[-0.66, 2.62], [0.7, 2.9], [-0.85, 2.92], [0.87, 2.6]];
const DUST = 50;
const ICE = 29; // taille de l'image de la glace, en mètres

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => x * x * (3 - 2 * x);
const V = (x = 0, y = 0, z = 0) => new T.Vector3(x, y, z);
type Path = [T.Vector3, T.Vector3, T.Vector3, T.Vector3];

function bezier([a, b, c, d]: Path, t: number, out: T.Vector3) {
  const u = 1 - t;
  return out.set(0, 0, 0).addScaledVector(a, u * u * u).addScaledVector(b, 3 * u * u * t).addScaledVector(c, 3 * u * t * t).addScaledVector(d, t * t * t);
}

/** Une boule en voyage : du lac vers une branche, ou l'inverse. */
interface Trip {
  slot: number;
  tint: Tint;
  home: boolean; // vrai quand elle retourne au lac
  t: number;
  from: T.Vector3; // où elle flottait sous la glace
  path: Path; // de la glace à la branche
  hook: T.Vector3;
  radius: number;
  first: number; // rayon sous la glace : elle prend celui de sa place en chemin
  lean: T.Vector3; // de quel côté elle se balance
  landed: boolean;
  pierced: boolean;
  /** Passes d'affinage à attendre avant de laisser la vraie boule prendre sa place. */
  settle: number;
}

/** Une boule qui attend sous la glace. */
interface Idle {
  tint: Tint;
  seed: number;
  place: number; // sa place dans WAITING
  radius: number;
  show: number;
  at: T.Vector3;
}

/**
 * Les boules que le visiteur accroche. Elles attendent sous la glace, la percent, montent vers la branche touchée et s'y balancent.
 * Pendant le voyage, elles sont dessinées par-dessus l'image finie, avec la même lumière ; ensuite, elles font partie du sapin.
 */
export class Hang {
  /** Prévenue quand une boule sort du lac, y retombe ou touche sa branche : à gauche (-1) ou à droite (1) de l'image, et sa hauteur dans le sapin, de 0 à 1. */
  onSound: (what: 'sort' | 'retombe' | 'branche', pan: number, high: number) => void = () => {};
  /** Prévenue quand une branche bouge : quantité de neige qui en tombe, et élan, vers le bas (-) ou vers le haut. */
  onShake: (hook: T.Vector3, snow: number, push: number) => void = () => {};
  /** Places prises par le visiteur. */
  readonly mine = new Set<number>();
  private trips: Trip[] = [];
  private pool: Idle[] = [];
  private open = 0; // les boules qui attendent montent sous la surface, ou replongent
  private ready = false;
  private seed = 1;
  private angle: number | null = null;
  readonly scene = new T.Scene();
  private none = new T.Camera();
  private ball: T.Mesh;
  private dust: T.Mesh;
  private ring: T.Mesh;
  private point = V();
  private uniforms;
  private bulbs: Float32Array;
  private cover: Cover;

  constructor(private set: Baubles, file: TreeFile, private palette: Palette, pattern: T.Texture, pipe: Pipeline) {
    this.bulbs = file.bulbs;
    this.cover = new Cover(file);
    const own = (this.uniforms = {
      uVP: { value: new T.Matrix4() },
      // Le tremblement des passes n'a pas lieu d'être ici : la boule est déjà lisse.
      uJ2: { value: new T.Vector2() },
      uJ3: { value: V() },
      uPx: { value: 0.002 },
      uDepth: { value: null as T.Texture | null },
      uIce: { value: pattern },
      uB: { value: new T.Vector4() },
      uC: { value: new T.Vector4() },
      uSeed: { value: V() },
      uUp: { value: V(0, 1, 0) },
      uLamp: { value: [V(), V(), V(), V()] },
      /** Présence, chaleur qu'elle garde du monde d'en dessous, halo. */
      uShow: { value: V() },
      uPath: { value: [V(), V(), V(), V()] },
      uHook: { value: V() },
      /** Temps depuis que la glace a cédé, puis depuis que la branche a bougé ; durée du vol. */
      uWhen: { value: V() },
      uHome: { value: 0 },
    });
    const c = pipe.composite.uniforms;
    const shared = { ...own, q0: c.q0!, E: c.E!, uGlow: c.uGlow!, uNight: c.uNight!, uOut: c.uOut!, uTint: c.uTint! };
    const over = { side: T.DoubleSide, transparent: true, depthTest: false, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor } as const;
    // highp : sinon, un téléphone lit la profondeur à 50 centimètres près.
    const head = /* glsl */ `uniform highp sampler2D uDepth; uniform vec4 uB,uC; uniform vec3 uShow,uWhen; uniform mat4 uVP; uniform float uPx;\n`;

    const ball = material({
      uniforms: shared,
      params: over,
      vertex: /* glsl */ `in vec2 aQ; uniform vec4 uB; out vec3 vP;
void main(){ vec3 V=normalize(uEye-uB.xyz),X=normalize(cross(vec3(0,1,0),V)),Y=cross(V,X); vP=uB.xyz+(X*aQ.x+Y*aQ.y)*uB.w*4.2; vIce=1.; gl_Position=uVP*vec4(vP,1.); }`,
      fragment: /* glsl */ `in vec3 vP; ${head}uniform sampler2D uIce; uniform vec3 uSeed,uUp,uTone,uLamp[4]; ${BALL}${GILT}${DEVELOPED}
/** Part visible d'un point : quatre mesures autour du pixel, pour que les aiguilles passent devant sans crénelage. */
float seen(vec3 P){ vec4 c=uVP*vec4(P+.008*normalize(uEye-P),1.); float z=c.z/c.w*.5+.5,s=0.; vec2 u=gl_FragCoord.xy/uOut,e=.7/uOut; for(int i=0;i<4;i++) s+=step(z-1e-6,textureLod(uDepth,u+e*(vec2(i&1,i>>1)*2.-1.),0.).r); return s*.25; }
void main(){
  vec3 D=normalize(vP-uEye),oc=vP-uB.xyz; float b=dot(oc,D); vec3 m=oc-b*D; float d=length(m),R=uB.w,px=uPx*length(vP-uEye);
  vec3 P=vP+D*(-b-sqrt(max(R*R-d*d,0.))),N=(P-uB.xyz)/R;
  // Ce qui est encore sous la surface se voit à travers la glace : flou, voilé par le givre.
  vec3 I=uEye-D*uEye.y/min(D.y,-1e-3); float deep=D.y<0.?smoothstep(.004,-.010,P.y):0.;
  vec4 ice=deep>0.?texture(uIce,I.xz/${ICE.toFixed(1)}+.5):vec4(1.,1.,0.,0.);
  float edge=mix(clamp((R-d)/px+.5,0.,1.),smoothstep(R+max(px*1.3,R*.07),R-max(px*1.3,R*.09),d),deep),see=seen(deep>.5?I:P);
  vec3 S,G,U; ball(uB,uC,uSeed,P,D,uLamp[0],uLamp[1],uLamp[2],uLamp[3],0.,S,G,U);
  float nv=clamp(dot(N,-D),0.,1.); U*=mix(1.,4.,deep); G+=uC.rgb*vec3(1.05,.62,.30)*(.05+.34*pow(1.-nv,2.4))*uShow.y;
  // L'attache, vue de face : un petit cylindre d'or et son fil.
  vec3 A=normalize(uUp-D*dot(uUp,D)),B=cross(D,A); vec2 q=vec2(dot(m,B),dot(m,A))/R; float e=px/R,w=.235;
  float cap=clamp((w-abs(q.x))/e+.5,0.,1.)*clamp((1.15-q.y)/e+.5,0.,1.)*step(.80,q.y)*(1.-edge),wire=clamp((.026-abs(q.x))/e+.5,0.,1.)*step(1.1,q.y)*clamp((1.40-q.y)/e+.5,0.,1.)*min(1.,.052/e);
  float metal=max(cap,wire*(1.-cap)); if(metal>0.){ vec3 s,g,n=normalize(B*clamp(q.x/w,-1.,1.)-D*sqrt(max(.02,1.-q.x*q.x/(w*w)))); gilt(uB.xyz+m,n,s,g); S=mix(s,S,edge); G=mix(g+vec3(.95,.60,.22)*.22*uShow.y,G,edge); U*=edge; }
  float a=max(edge,metal); vec3 col=developed(S,G,U);
  vec2 k=max(vec2(0.),ice.rg*.12-.0050); float line=(1.-smoothstep(px*.3,px*1.6+.003,k.x))+.6*(1.-smoothstep(px*.2,px*1.2+.002,k.y));
  float fog=min(1.,ice.a*1.1+.05); col=mix(col,mix(mix(col,vec3(.19,.25,.36),fog*.5),vec3(.50,.52,.62),min(1.,line*.42)),deep); a*=mix(1.,.94*(1.-smoothstep(.25,.6,ice.b)),deep);
  // Halo : elle garde un moment la chaleur du monde d'en dessous. Sous la glace, le givre et les fissures le rattrapent.
  float o=max(0.,d/R-1.),glow=exp(-o*1.55)*.30+exp(-o*5.)*.26; glow*=smoothstep(3.2,1.,o);
  if(D.y<0.&&uB.y<0.) glow*=.40+1.7*ice.a+1.1*line;
  vec3 warm=mix(vec3(1.,.66,.30)*uTone,uC.rgb/max(max(uC.r,uC.g),uC.b),.35)*glow*uShow.z*seen(uB.y<0.&&D.y<0.?I:vP);
  a*=see*uShow.x; oS=vec4(col*a+warm*uShow.x*(1.-a),a); }`,
    });
    const g = new T.BufferGeometry();
    g.setAttribute('aQ', new T.Float32BufferAttribute([-1, -1, 1, -1, -1, 1, 1, 1], 2));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    this.ball = new T.Mesh(g, ball);

    // Poussière d'or derrière elle, éclats de glace.
    const bits = new T.InstancedBufferGeometry();
    bits.setAttribute('aQ', g.getAttribute('aQ'));
    bits.setIndex(g.index);
    let s = 5;
    const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    bits.setAttribute('aR', new T.InstancedBufferAttribute(Float32Array.from({ length: DUST * 4 }, rnd), 4));
    bits.instanceCount = DUST;
    const dust = material({
      uniforms: shared,
      params: over,
      vertex: /* glsl */ `in vec2 aQ; in vec4 aR; uniform vec3 uPath[4],uHook,uWhen,uSeed,uTone; uniform vec4 uB; uniform float uPx,uHome; out vec2 q; flat out vec4 vC; flat out float vZ;
vec3 way(float t){ float u=1.-t; return uPath[0]*u*u*u+uPath[1]*3.*u*u*t+uPath[2]*3.*u*t*t+uPath[3]*t*t*t; }
void main(){ q=aQ; vIce=1.; gl_Position=vec4(2.,2.,2.,1.); vC=vec4(0.); vZ=0.; vec4 r=fract(aR+uSeed.xyzx*vec4(7.3,3.1,5.7,1.9)); vec3 P; float size,a; vec3 col; float turn=r.w*6.283;
  if(gl_InstanceID<36){ // poussière
    float born=r.x*uWhen.z,age=uWhen.x-born,life=.7+.7*r.y; if(age<0.||age>life||uHome>.5) return; float k=born/uWhen.z; k=mix(k*k*(3.-2.*k),1.-pow(1.-k,3.),.5); P=way(k)+uB.w*.8*vec3(sin(turn),cos(turn*1.7),cos(turn))+vec3(sin(turn),-.25-.5*age,cos(turn))*.07*age; if(P.y<.01) return;
    a=smoothstep(0.,.08,age)*pow(1.-age/life,1.4)*(.55+.45*sin(age*21.+turn)); size=mix(.0026,.0066,r.z*r.z); col=vec3(1.,.76,.42)*uTone*1.5;
  } else if(gl_InstanceID<50){ // éclats de glace
    float t=uWhen.x; if(t<0.||t>1.1) return; vec3 v=vec3(cos(turn)*(.18+.45*r.x),.75+1.05*r.y,sin(turn)*(.18+.45*r.x)); P=uPath[0]+v*t-vec3(0.,1.9*t*t,0.); if(P.y<0.) return; float flash=.35+.9*pow(.5+.5*sin(t*(14.+20.*r.z)+turn),6.);
    a=smoothstep(1.1,.5,t)*flash; size=mix(.006,.016,r.z*r.z); col=mix(vec3(.62,.80,1.),vec3(1.,.82,.55),step(.6,r.w));
  } else return;
  vec3 E=uEye-P; float d=length(E),rp=max(size,uPx*d*.75); a*=size*size/(rp*rp); vec3 V=E/d,X=normalize(cross(vec3(0,1,0),V)),Y=cross(V,X); vC=vec4(col,a);
  gl_Position=uVP*vec4(P+(X*aQ.x+Y*aQ.y)*rp,1.); vZ=gl_Position.z/gl_Position.w*.5+.5; }`,
      fragment: /* glsl */ `in vec2 q; flat in vec4 vC; flat in float vZ; uniform highp sampler2D uDepth; uniform vec2 uOut;
void main(){ float a=vC.a*smoothstep(1.,.2,dot(q,q)); if(a<.004||textureLod(uDepth,gl_FragCoord.xy/uOut,0.).r<vZ) discard; oS=vec4(vC.rgb*a,a*.7); }`,
    });
    this.dust = new T.Mesh(bits, dust);

    // La glace cède : un anneau s'élargit, et les fissures voisines s'allument.
    const plane = new T.PlaneGeometry(2, 2);
    plane.rotateX(-Math.PI / 2);
    const ring = material({
      uniforms: shared,
      params: { ...over, blendDst: T.OneMinusSrcColorFactor },
      vertex: `in vec3 position; uniform vec3 uPath[4]; out vec2 q; out vec3 vP; void main(){ q=position.xz; vP=vec3(uPath[0].x,.004,uPath[0].z)+vec3(q.x,0.,q.y)*.75; vIce=1.; gl_Position=uVP*vec4(vP,1.); }`,
      fragment: /* glsl */ `in vec2 q; in vec3 vP; ${head}uniform vec2 uOut; uniform vec3 uTone; uniform sampler2D uIce; ${NOISE}
void main(){ float t=uWhen.x,r=length(q)*.75; if(t<0.||t>1.7||r>.75||textureLod(uDepth,gl_FragCoord.xy/uOut,0.).r<gl_FragCoord.z-2e-5) discard;
  vec4 b=texture(uIce,vP.xz/${ICE.toFixed(1)}+.5); vec2 k=max(vec2(0.),b.rg*.12-.0050); float px=uPx*length(uEye-vP);
  float w=.08+.62*(1.-exp(-t*2.6)),y=(r-w)/max(.014,px),wave=exp(-y*y)*exp(-t*2.6)*.75;
  float a=atan(q.y,q.x),rim=uB.w*(1.25+.35*n2(vec2(a*2.2+9.,1.))),h=(r-rim)/max(.006,px),hole=exp(-h*h)*.55*smoothstep(1.7,.4,t);
  float line=max(1.-smoothstep(0.,max(.008,px*1.4),k.x),.55*(1.-smoothstep(0.,max(.006,px*1.4),k.y)))*exp(-r*5.5)*exp(-t*1.6)*1.1,flash=exp(-r*r*46.)*exp(-t*7.)*.9;
  float g=(wave+hole+line+flash+b.a*.35*exp(-r*7.)*exp(-t*2.2))*smoothstep(.75,.55,r)*smoothstep(0.,.03,t)*(1.-smoothstep(.3,.6,b.b)); oS=vec4(min(vec3(1.,.72,.36)*uTone*g,1.),1.); }`,
    });
    this.ring = new T.Mesh(plane, ring);
    for (const m of [this.ring, this.dust, this.ball]) {
      m.frustumCulled = false;
      this.scene.add(m);
    }
    this.pool = WAITING.map((_, i) => this.wait(i));
  }

  private wait(place: number): Idle {
    const seed = ++this.seed;
    return { tint: tintOf(this.palette, seed + 300), seed, place, radius: 0.056 + 0.018 * Math.abs(Math.sin(seed * 5.1)), show: 0, at: V() };
  }

  /** Change de couleurs, y compris pour les boules déjà accrochées. */
  dress(palette: Palette) {
    this.palette = palette;
    for (const p of this.pool) p.tint = tintOf(palette, p.seed + 300);
    for (const t of this.trips) t.tint = this.set.tintAt(t.slot);
  }

  /**
   * Place libre près du doigt, là où la boule se verra bien. x et y : de -1 à 1 dans l'image.
   * Sans doigt, la place la plus dégagée et la plus loin des autres boules.
   */
  near(camera: T.PerspectiveCamera, x?: number, y?: number): number | null {
    let best = null as number | null;
    let least = x === undefined ? Infinity : 0.62;
    const { hooks } = this.set;
    for (let i = this.set.start; i < hooks.length; i++) {
      if (this.mine.has(i)) continue;
      const [hx, hy, hz, r] = hooks[i]!;
      const hidden = () => 1 - this.cover.seen(hx, hy - r * DROP, hz, r, camera.position);
      let d = this.gap(i, x ?? 0, y ?? 0, camera);
      if (d === Infinity) continue;
      if (x === undefined) {
        d = 3 * hidden();
        let room = 1;
        for (let k = 0; k < hooks.length; k++) if (k < this.set.start || this.mine.has(k)) room = Math.min(room, Math.hypot(hx - hooks[k]![0], hy - hooks[k]![1], hz - hooks[k]![2]));
        d -= 6 * room;
      } else if (d < least) d += 0.42 * hidden();
      if (d < least) {
        least = d;
        best = i;
      }
    }
    return best;
  }

  /** Une branche au hasard, bien en vue. */
  branch(camera: T.PerspectiveCamera): T.Vector3 | null {
    const { hooks } = this.set;
    for (let k = 0; k < 12; k++) {
      const i = Math.floor(Math.random() * hooks.length);
      const [x, y, z, r] = hooks[i]!;
      if (this.gap(i, 0, 0, camera) < Infinity && this.cover.seen(x, y - r * DROP, z, r, camera.position) > 0.6) return V(x, y, z);
    }
    return null;
  }

  /** Boule du visiteur sous le doigt. reach : distance acceptée, en demi-hauteurs d'image. */
  mineAt(x: number, y: number, camera: T.PerspectiveCamera, reach: number): number | null {
    const metre = this.metre(camera);
    let best = null as number | null;
    let least = Infinity;
    for (const i of this.mine) {
      const d = this.gap(i, x, y, camera);
      if (d >= least || d >= Math.max(reach * metre, this.set.hooks[i]![3] * 1.15) || this.trips.some((t) => t.slot === i && !t.landed)) continue;
      least = d;
      best = i;
    }
    return best;
  }

  /** Boule qui attend sous la glace, sous le doigt. */
  waitingAt(x: number, y: number, camera: T.PerspectiveCamera, reach: number): Idle | null {
    if (this.open < 0.5) return null;
    let best = null as Idle | null;
    let least = reach * 1.6;
    for (const p of this.pool) {
      const q = this.point.copy(p.at).project(camera);
      const d = Math.hypot((q.x - x) * camera.aspect, q.y - y);
      if (p.show <= 0.5 || d >= least) continue;
      least = d;
      best = p;
    }
    return best;
  }

  /** Mètres par demi-hauteur d'image, à la distance du sapin. */
  private metre(camera: T.PerspectiveCamera) {
    return Math.hypot(camera.position.x, camera.position.z) * Math.tan((camera.fov * Math.PI) / 360);
  }

  /** Distance à l'écran entre un point et une boule, en mètres. Infinie si elle est derrière l'arbre. */
  private gap(i: number, x: number, y: number, camera: T.PerspectiveCamera) {
    const [hx, hy, hz, r] = this.set.hooks[i]!;
    const e = camera.position;
    const facing = (hx * e.x + hz * e.z) / Math.hypot(e.x, e.z);
    if (facing < -0.04 || (facing < 0.1 && Math.hypot(hx, hz) > 0.3)) return Infinity;
    const p = this.point.set(hx, hy - r * DROP, hz).project(camera);
    if (Math.abs(p.x) > 0.96 || Math.abs(p.y) > 0.96) return Infinity;
    return Math.hypot((p.x - x) * camera.aspect, p.y - y) * this.metre(camera);
  }

  /** Accroche une boule à une place libre. chosen : celle que le visiteur a touchée sous la glace. */
  hang(slot: number, camera: T.PerspectiveCamera, calm = false, chosen?: Idle) {
    const [x, y, z, r] = this.set.hooks[slot]!;
    const e = V(camera.position.x, 0, camera.position.z).normalize();
    const side = V(e.z, 0, -e.x);
    const across = Math.max(-1.7, Math.min(1.7, (x * side.x + z * side.z) * 1.25));
    // Elle vient de celles qui attendent sous la glace, s'il y en a ; sinon, du reflet lui-même.
    let from: T.Vector3;
    let tint: Tint;
    let first = r;
    const near = this.open > 0.5 ? (chosen ?? this.pool.filter((p) => p.show > 0.5).sort((a, b) => Math.abs(this.lateral(a.at, side) - across) - Math.abs(this.lateral(b.at, side) - across))[0]) : undefined;
    if (near) {
      from = near.at.clone();
      tint = near.tint;
      first = near.radius * (camera.aspect < 0.85 ? 0.72 : 1);
      Object.assign(near, this.wait(near.place));
    } else {
      from = V(x, -y * 0.62, z).addScaledVector(e, 0.9);
      tint = tintOf(this.palette, ++this.seed + 300);
    }
    const hole = near ? from.clone().setY(0).addScaledVector(side, (across - this.lateral(from, side)) * 0.25) : e.clone().multiplyScalar(2.72).addScaledVector(side, across);
    const rest = V(x, y - r * DROP, z);
    const out = V(x, 0, z).normalize().lerp(e, 0.35).normalize();
    const path: Path = [hole, hole.clone().add(V(0, 0.4 + 0.5 * y, 0)).addScaledVector(e, 0.12), rest.clone().addScaledVector(out, 0.3).add(V(0, -0.1, 0)), rest];
    this.mine.add(slot);
    this.set.tint(slot, tint);
    const lean = rest.clone().sub(path[2]).setY(0).normalize();
    this.trips.push({ slot, tint, home: false, t: calm ? TIME.under + TIME.air + TIME.swing : 0, from, path, hook: V(x, y, z), radius: r, first, lean, landed: false, pierced: calm, settle: -1 });
  }

  private lateral(p: T.Vector3, side: T.Vector3) {
    return p.x * side.x + p.z * side.z;
  }

  /** Rend une boule au lac. */
  drop(slot: number, camera: T.PerspectiveCamera, pipe: Pipeline) {
    this.trips = this.trips.filter((t) => t.slot !== slot);
    const [x, y, z, r] = this.set.hooks[slot]!;
    const e = V(camera.position.x, 0, camera.position.z).normalize();
    const side = V(e.z, 0, -e.x);
    const rest = V(x, y - r * DROP, z);
    const hole = e.clone().multiplyScalar(2.62).addScaledVector(side, Math.max(-1.7, Math.min(1.7, (x * side.x + z * side.z) * 1.3)));
    const out = V(x, 0, z).normalize().lerp(e, 0.5).normalize();
    const path: Path = [hole, hole.clone().add(V(0, 0.5 * y, 0)).addScaledVector(e, -0.15), rest.clone().addScaledVector(out, 0.5), rest];
    this.mine.delete(slot);
    this.onShake(V(x, y, z), 0.7, 0.8);
    this.set.show(slot, 'real', false);
    this.set.show(slot, 'mirror', false);
    this.redraw(rest, r, pipe);
    this.trips.push({ slot, tint: this.set.tintAt(slot), home: true, t: 0, from: hole.clone().setY(-0.75), path, hook: V(x, y, z), radius: r, first: r, lean: V(1, 0, 0), landed: true, pierced: false, settle: -1 });
  }

  /** Rien ne vole en ce moment. */
  get still() {
    return !this.trips.length;
  }

  /** Ce que le visiteur a accroché, pour le retrouver ailleurs. */
  get hung(): Hung[] {
    const { balls } = this.palette;
    return [...this.mine].map((i): Hung => {
      const [r, g, b, finish] = this.set.tintAt(i);
      const far = (k: number) => Math.hypot(balls[k]!.color[0] - r, balls[k]!.color[1] - g, balls[k]!.color[2] - b) + Math.abs(balls[k]!.finish - finish);
      return [i - this.set.start, balls.reduce((best, _, k) => (far(k) < far(best) ? k : best), 0)];
    });
  }

  /** Donne au sapin les boules que quelqu'un d'autre y a mises, sans voyage. */
  restore(balls: Hung[]) {
    for (const [place, kind] of balls) {
      const i = place + this.set.start;
      const ball = this.palette.balls[kind];
      if (!ball || i >= this.set.hooks.length || this.mine.has(i)) continue;
      this.mine.add(i);
      this.set.tint(i, [...ball.color, ball.finish]);
      this.set.show(i, 'real', true);
      this.set.show(i, 'mirror', true);
    }
  }

  /** L'image change à l'endroit d'une boule, et là où on la voit dans la glace. */
  private redraw(at: T.Vector3, r: number, pipe: Pipeline) {
    pipe.refresh(at, r * 1.8, 1, 4);
    pipe.refresh(this.point.set(at.x, -at.y, at.z), r * 1.6 + 0.05, 5, 16);
  }

  /** Avance d'une image. choosing : le visiteur est en train de décorer. */
  update(dt: number, choosing: boolean, camera: T.PerspectiveCamera, pipe: Pipeline, moving: boolean) {
    this.open += ((choosing ? 1 : 0) - this.open) * (1 - Math.exp(-dt * 1.8));
    if (!choosing && this.open < 0.01) this.open = 0;
    // Elles suivent celui qui tourne autour du sapin, avec un peu de retard.
    const wish = Math.atan2(camera.position.x, camera.position.z);
    this.angle ??= wish;
    this.angle += Math.atan2(Math.sin(wish - this.angle), Math.cos(wish - this.angle)) * (1 - Math.exp(-dt * 1.6));
    if (!this.open) this.angle = wish;
    for (const t of this.trips) this.travel(t, dt, camera, pipe, moving);
    this.trips = this.trips.filter((t) => t.settle < 1);
  }

  private travel(t: Trip, dt: number, camera: T.PerspectiveCamera, pipe: Pipeline, moving: boolean) {
    t.t += dt;
    const pan = () => clamp(this.point.copy(t.path[0]).project(camera).x / 2 + 0.5) * 1.2 - 0.6;
    if (t.home) {
      if (!t.pierced && t.t >= TIME.fall) {
        t.pierced = true;
        this.onSound('retombe', pan(), 0);
      }
      if (t.t > TIME.fall + Math.max(TIME.sink, 1.7)) t.settle = 1;
      return;
    }
    if (!t.pierced && t.t >= TIME.under) {
      t.pierced = true;
      this.onSound('sort', pan(), 0);
    }
    if (!t.landed && t.t >= TIME.under + TIME.air) {
      t.landed = true;
      // Sans mouvement demandé, la boule est déjà en place : rien ne tombe.
      if (t.t < TIME.under + TIME.air + 0.5) this.onShake(t.hook, 1, -1);
      this.onSound('branche', clamp(this.point.copy(t.hook).project(camera).x / 2 + 0.5) * 1.2 - 0.6, clamp((t.hook.y - 0.3) / 2));
      this.set.show(t.slot, 'mirror', true);
      pipe.refresh(this.point.set(t.hook.x, t.radius * DROP - t.hook.y, t.hook.z), t.radius * 1.6 + 0.05, 5, 16);
    }
    if (t.landed && t.settle < 0 && t.t >= TIME.under + TIME.air + TIME.swing) {
      // Elle ne bouge plus : la vraie boule prend sa place, et celle-ci s'efface dessus.
      t.settle = 0;
      this.set.show(t.slot, 'real', true);
      if (!moving) pipe.refresh(t.path[3], t.radius * 1.8, 4, 14);
    }
    if (t.settle >= 0) t.settle += dt / (0.5 + TIME.fade);
  }

  /** Temps sous la glace et dans l'air d'une boule en voyage, puis tout ce qu'il faut pour la dessiner. */
  private pose(t: Trip) {
    const u = this.uniforms;
    const { x, y, z } = t.hook;
    u.uSeed.value.set(x, y - t.radius * DROP, z);
    u.uUp.value.set(0, 1, 0);
    u.uHook.value.copy(t.hook);
    u.uHome.value = t.home ? 1 : 0;
    t.path.forEach((p, i) => u.uPath.value[i]!.copy(p));
    const p = this.point;
    let [show, warm, halo] = [1, 0, 0];
    if (t.home) {
      // Elle tombe comme une vraie boule, traverse la glace et s'éteint en coulant.
      const k = clamp(t.t / TIME.fall);
      const s = clamp((t.t - TIME.fall) / TIME.sink);
      if (k < 1) bezier(t.path, 1 - k ** 1.9, p);
      else p.lerpVectors(t.path[0], t.from, 1 - (1 - s) ** 2);
      warm = halo = ease(s) * 0.9;
      show = 1 - ease(clamp((s - 0.35) / 0.65));
      u.uWhen.value.set(t.t - TIME.fall, t.t, TIME.air);
    } else {
      const under = clamp(t.t / TIME.under);
      const air = clamp((t.t - TIME.under) / TIME.air);
      const after = t.t - TIME.under - TIME.air;
      if (air <= 0) {
        p.lerpVectors(t.from, t.path[0], under * under * (0.35 + 0.65 * under));
        show = clamp(t.t * 5);
      } else if (after <= 0) {
        bezier(t.path, (ease(air) + 1 - (1 - air) ** 3) / 2, p);
      }
      const swing = after > 0 ? 0.42 * Math.exp(-after * 1.75) * Math.cos(after * 7.4 - 0.6) : 0;
      if (after > 0) {
        u.uUp.value.set(-t.lean.x * Math.sin(swing), Math.cos(swing), -t.lean.z * Math.sin(swing));
        p.copy(t.hook).addScaledVector(u.uUp.value, -t.radius * DROP);
        p.y += sway(after, -1);
      } else if (air > 0) {
        // En vol, elle penche vers là où elle va ; juste avant d'arriver, elle prend l'élan du balancement.
        const lead = 0.42 * Math.cos(-0.6) * ease(air);
        u.uUp.value.set(-t.lean.x * Math.sin(lead), Math.cos(lead), -t.lean.z * Math.sin(lead));
        const end = ease(clamp((air - 0.6) / 0.4));
        p.lerp(V().copy(t.hook).addScaledVector(u.uUp.value, -t.radius * DROP), end);
      }
      warm = air < 1 ? 1 - 0.85 * ease(air) : 0.15 * Math.exp(-after * 1.6);
      halo = air < 1 ? 1 - 0.5 * ease(air) : 0.5 * Math.exp(-after * 2.2);
      if (t.settle > 0) show = 1 - clamp((t.settle * (0.5 + TIME.fade) - 0.5) / TIME.fade);
      u.uWhen.value.set(t.t - TIME.under, after, TIME.air);
    }
    this.put(p, t.first + (t.radius - t.first) * ease(clamp((t.t - TIME.under) / TIME.air)), t.tint, show, warm, halo);
  }

  private put(p: T.Vector3, r: number, tint: Tint, show: number, warm: number, halo: number) {
    const u = this.uniforms;
    u.uB.value.set(p.x, p.y, p.z, r);
    u.uC.value.set(...tint);
    u.uShow.value.set(show, warm, halo);
    lampsNear(this.bulbs, p.x, p.y, p.z).forEach((b, k) => u.uLamp.value[k]!.fromArray(this.bulbs, b));
  }

  draw(r: T.WebGLRenderer, camera: T.PerspectiveCamera, pipe: Pipeline, time: number) {
    const blank = !this.ready; // premier tracé à blanc : sans lui, la première boule figerait l'image
    this.ready = true;
    if (!this.open && !this.trips.length && !blank) return;
    const u = this.uniforms;
    u.uVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uDepth.value = pipe.depth;
    u.uPx.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / pipe.outH;
    r.setRenderTarget(null);
    // Celles qui attendent flottent juste sous la surface, de part et d'autre du reflet.
    this.ring.visible = this.dust.visible = false;
    const high = camera.aspect < 0.85;
    if (this.open)
      for (const p of this.pool) {
        const spot = (high ? WAITING_HIGH : WAITING)[p.place];
        if (!spot) {
          p.show = 0;
          continue;
        }
        p.show = Math.min(1, p.show + 0.012);
        const [place, away] = spot;
        const out = away + 0.05 * Math.sin(time * 0.31 + p.seed);
        const span = Math.min(2.1, this.metre(camera) * (1 - out / Math.hypot(camera.position.x, camera.position.z)) * camera.aspect * (high ? 1 : 0.86));
        const radius = p.radius * (high ? 0.72 : 1);
        const across = place * span + 0.05 * Math.sin(time * 0.23 + p.seed * 2.1);
        const [s, c] = [Math.sin(this.angle!), Math.cos(this.angle!)];
        p.at.set(s * out + c * across, -radius - 0.035 - 0.02 * Math.sin(time * 0.8 + p.seed * 1.7) - 0.45 * (1 - ease(this.open * p.show)), c * out - s * across);
        u.uSeed.value.set(p.seed * 0.137, p.seed * 0.311, p.seed * 0.173);
        const roll = 1.05 * Math.sin(p.seed * 2.7) + 0.16 * Math.sin(time * 0.5 + p.seed);
        u.uUp.value.set(c * Math.sin(roll), Math.cos(roll), -s * Math.sin(roll));
        this.put(p.at, radius, p.tint, this.open * p.show, 1, 0.8);
        r.render(this.scene, this.none);
      }
    this.ring.visible = this.dust.visible = true;
    if (blank) {
      u.uB.value.set(0, 0, 0, 0);
      u.uWhen.value.set(-1, -1, 1);
      r.render(this.scene, this.none);
    }
    for (const t of this.trips) {
      this.pose(t);
      r.render(this.scene, this.none);
    }
  }
}
