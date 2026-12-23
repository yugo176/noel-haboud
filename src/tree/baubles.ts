import * as T from 'three';
import { LIGHT, NOISE } from '../render/glsl';
import { material } from '../render/shared';
import type { Palette } from './palettes';

/** Un point de branche où pend une boule, et le rayon de cette boule. */
export type Hook = [x: number, y: number, z: number, r: number];
/** Couleur, puis finition : 0 miroir, 1 satin, 2 pailletée. */
export type Tint = [r: number, g: number, b: number, finish: number];

/** Le centre d'une boule pend à 1,32 rayon sous son crochet. */
export const DROP = 1.32;
/** Ajouté à la finition d'une boule sortie du lac : elle n'a pas encore reçu de neige. */
const FRESH = 4;

/** Tirage répétable : la même boule reçoit toujours la même part de la palette. */
export function tintOf(palette: Palette, seed: number): Tint {
  let u = (Math.sin(seed * 78.233 + 4.1) * 43758.5453) % 1;
  if (u < 0) u += 1;
  let pick = palette.balls[0]!;
  for (const b of palette.balls) {
    pick = b;
    if ((u -= b.share) < 0) break;
  }
  return [...pick.color, pick.finish];
}

/** Les quatre ampoules les plus proches d'un point : ce sont elles que la boule reflète. */
export function lampsNear(bulbs: Float32Array, x: number, y: number, z: number): number[] {
  const best = [Infinity, Infinity, Infinity, Infinity];
  const at = [0, 0, 0, 0];
  for (let b = 0; b < bulbs.length; b += 3) {
    const d = (bulbs[b]! - x) ** 2 + (bulbs[b + 1]! - y) ** 2 + (bulbs[b + 2]! - z) ** 2;
    if (d >= best[3]!) continue;
    let k = 3;
    for (; k > 0 && best[k - 1]! > d; k--) {
      best[k] = best[k - 1]!;
      at[k] = at[k - 1]!;
    }
    best[k] = d;
    at[k] = b;
  }
  return at;
}

const quad = () => {
  const g = new T.InstancedBufferGeometry();
  g.setAttribute('aQ', new T.Float32BufferAttribute([-1, -1, 1, -1, -1, 1, 1, 1], 2));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  return g;
};

/** Anneaux empilés autour d'un axe vertical : rayon du bas, hauteurs, rayon du haut. */
function lathe(rings: [r0: number, y0: number, y1: number, r1: number][]): T.InstancedBufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const n = 10;
  for (const [r0, y0, y1, r1] of rings) {
    const o = pos.length / 3;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const [c, s] = [Math.cos(a), Math.sin(a)];
      pos.push(c * r0, y0, s * r0, c * r1, y1, s * r1);
      nor.push(c, 0.25, s, c, 0.25, s);
      if (i) idx.push(o + i * 2 - 2, o + i * 2 - 1, o + i * 2, o + i * 2 - 1, o + i * 2 + 1, o + i * 2);
    }
  }
  const g = new T.InstancedBufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/** Attache dorée d'une boule de rayon 1 : un petit cylindre, son couvercle et son anneau. */
export const capGeometry = () => lathe([[0.24, 0.95, 1.14, 0.22], [0.22, 1.14, 1.17, 0.03], [0.022, 1.15, 1.42, 0.022]]);

/** La douille qui porte l'étoile, à la pointe du sapin. */
export function socketGeometry(height: number): T.InstancedBufferGeometry {
  const g = lathe([[0.012, height - 0.06, height + 0.04, 0.007]]);
  g.setAttribute('aB', new T.InstancedBufferAttribute(new Float32Array([0, 0, 0, 1]), 4));
  g.instanceCount = 1;
  return g;
}

/**
 * Toutes les places où une boule peut pendre, occupées ou non : une place vide a un rayon nul.
 * Le vrai sapin et son reflet ont chacun leur liste, car une boule arrive d'abord dans l'un, puis dans l'autre.
 */
export class Baubles {
  readonly real = quad();
  readonly mirror = quad();
  readonly caps = capGeometry();
  private readonly at: Record<'real' | 'mirror', T.InstancedBufferAttribute>;
  private readonly tints: T.InstancedBufferAttribute;

  /** start : les premières places sont celles des boules déjà accrochées. */
  constructor(readonly hooks: Hook[], readonly start: number, bulbs: Float32Array, palette: Palette) {
    const list = (size: number) => new T.InstancedBufferAttribute(new Float32Array(hooks.length * size), size);
    this.at = { real: list(4), mirror: list(4) };
    this.tints = list(4);
    const lamps = [0, 1, 2, 3].map(() => list(3));
    hooks.forEach(([x, y, z, r], i) => lampsNear(bulbs, x, y - r * DROP, z).forEach((b, k) => lamps[k]!.array.set(bulbs.subarray(b, b + 3), i * 3)));
    for (const [name, g] of [['real', this.real], ['mirror', this.mirror], ['real', this.caps]] as const) {
      g.setAttribute('aB', this.at[name]);
      if (g !== this.caps) {
        g.setAttribute('aCol', this.tints);
        lamps.forEach((l, k) => g.setAttribute(`aL${k}`, l));
      }
      g.instanceCount = hooks.length;
    }
    for (let i = 0; i < start; i++) {
      this.show(i, 'real', true);
      this.show(i, 'mirror', true);
    }
    this.dress(palette);
  }

  /** Habille toutes les places des couleurs d'une palette. */
  dress(palette: Palette) {
    this.hooks.forEach((_, i) => this.tint(i, tintOf(palette, i)));
  }

  tint(i: number, [r, g, b, finish]: Tint) {
    this.tints.setXYZW(i, r, g, b, finish + (i < this.start ? 0 : FRESH));
    this.tints.needsUpdate = true;
  }

  tintAt(i: number): Tint {
    return [this.tints.getX(i), this.tints.getY(i), this.tints.getZ(i), this.tints.getW(i) % FRESH];
  }

  show(i: number, where: 'real' | 'mirror', on: boolean) {
    const [x, y, z, r] = this.hooks[i]!;
    this.at[where].setXYZW(i, x, y - r * DROP, z, on ? r : 0);
    this.at[where].needsUpdate = true;
  }
}

/** Ce que renvoie une boule. Commun à celles du sapin et à celles qui volent. */
export const BALL = /* glsl */ `
${NOISE}${LIGHT}
vec3 night(vec3 R){ // ce que la boule voit autour d'elle : ciel, lisière, glace
  vec3 c=mix(vec3(.030,.055,.12),vec3(.006,.012,.036),smoothstep(.02,.8,R.y)); c=mix(vec3(.007,.012,.024),c,smoothstep(-.08,.26,R.y+.10*n2(vec2(atan(R.z,R.x)*7.,1.))));
  return mix(vec3(.013,.022,.048),c,smoothstep(-.42,.02,R.y)); }
float lamp(vec3 P,vec3 R,vec3 l,float sharp){ vec3 d=l-P; float q=dot(d,d); return pow(max(0.,dot(R,d/sqrt(q))),sharp)*min(1.,.030/q); }
/** Vers le bas, la boule voit le sapin allumé sous la glace. Elle-même sous la glace, elle l'a tout près d'elle. */
float under(vec3 P,vec3 R){ if(P.y<0.){ float t=-dot(P.xz,R.xz)/max(dot(R.xz,R.xz),1e-4); vec3 p=P+R*t; float r=1.05*clamp(1.-abs(p.y)/2.75,0.,1.); return t<0.?0.:smoothstep(r+.6,r*.2,length(p.xz)); }
  if(R.y>-.02) return 0.; float t=max(-P.y/R.y,-dot(P.xz,R.xz)/max(dot(R.xz,R.xz),1e-4)); vec3 p=P+R*t; float r=1.05*clamp(1.+p.y/2.75,0.,1.); return smoothstep(r+.35,r*.3,length(p.xz)); }
/**
 * Lumière d'une boule au point P : froide, chaude, puis venue du reflet.
 * B : centre et rayon. C : couleur et finition. seed : ce qui distingue une boule d'une autre, même quand elle bouge. l0 à l3 : ses ampoules.
 */
void ball(vec4 B,vec4 C,vec3 seed,vec3 P,vec3 D,vec3 l0,vec3 l1,vec3 l2,vec3 l3,float snow,out vec3 S,out vec3 G,out vec3 U){
  vec3 N=(P-B.xyz)/B.w,V=-D,col=C.rgb; float fin=C.w; if(fin>3.5){ fin-=${FRESH}.; snow=0.; }
  if(fin>1.5){ vec3 q=floor(N*26.); N=normalize(N+.55*(vec3(h1(q),h1(q+5.3),h1(q+9.1))-.5)); }
  vec3 R=reflect(D,N); float nv=clamp(dot(N,V),0.,1.),F=pow(1.-nv,5.);
  vec3 Nd=normalize(vec3(B.x,0.,B.z)); float inside=smoothstep(.25,-.45,dot(R,Nd)); // côté sapin : sombre et vert
  float sh=moonVis(P+N*.006,uJ2);
  float sharp=fin<.5?1.:fin<1.5?.12:.5;
  vec3 env=mix(night(R),vec3(.006,.013,.009),inside*.85);
  if(fin>.5&&fin<1.5) env=mix(vec3(.018,.030,.066),vec3(.006,.010,.012),inside*.8);
  // Sous la lune, les rouges et les ors virent au gris : on leur rend leur chaleur. Les bleus et les argents n'en ont pas besoin.
  float heat=smoothstep(.10,.60,(col.r-col.b)/max(col.r,.02)),gold=smoothstep(.15,.45,col.g); vec3 tint=mix(vec3(1.),mix(vec3(1.75,.92,.85),vec3(1.64,1.0,.66),gold),heat),amber=mix(vec3(1.),vec3(1.,1.16,1.1),gold*heat);
  vec3 spec=mix(col*amber,vec3(1.),.06+.80*F),cool=mix(col*tint,vec3(1.),.05+.80*F);
  float ml=max(0.,dot(R,uMoonL)); S=env*cool*1.7+cool*uMoonC*sh*(pow(ml,mix(24.,900.,sharp))*mix(.5,9.,sharp))+col*tint*(uAmb*(.5+.5*N.y)*.22+uMoonC*sh*max(0.,dot(N,uMoonL))*.12);
  vec4 L=warmAt(P+N*.03); float nl=.5+.5*dot(N,L.yzw/max(L.x,1e-3)); float e=mix(26.,mix(190.,60.,below()),sharp);
  vec3 k=lamp(P,R,l0,e)*toneAt(l0)+lamp(P,R,l1,e)*toneAt(l1)+lamp(P,R,l2,e)*toneAt(l2)+lamp(P,R,l3,e)*toneAt(l3),tone=toneAt(P+N*.03);
  vec3 q=R*7.+seed*31.; vec3 c=fract(q)-.5; float far=smoothstep(.16,.02,length(c))*step(.72,h1(floor(q)))*inside; // guirlandes plus lointaines
  float seen=warmAt(P+R*.16).x*mix(.35,1.,inside);
  G=col*amber*uWarm*tone*L.x*uK*(.10+.22*nl)*mix(1.,.40,sharp)+spec*vec3(1.,.74,.42)*(k*mix(.9,mix(5.8,1.85,below()),sharp)+far*1.6*sharp*tone)+spec*vec3(1.,.55,.22)*tone*uK*mix(L.x*.10*(1.-.5*nv),seen*.30,sharp);
  float cap=snow*step(.35,fract(seed.x*91.7))*smoothstep(.80,.88,N.y+.16*(n3(P*55.)-.5)+.10*(n3(P*140.)-.5)+.05*fract(seed.z*57.)); // un peu de neige sur le dessus
  if(cap>0.){ vec3 a=vec3(.80,.85,.92); S=mix(S,a*(uAmb*.85+uMoonC*max(0.,dot(N,uMoonL))*sh*.8),cap); G=mix(G,vec3(.9,.8,.62)*uWarm*tone*L.x*nl*uK*.6,cap); }
  // De l'autre côté, son ventre reflète l'or posé sur la glace.
  if(uSide>.5&&uMir>0.){ U=vec3(0.); if(R.y<-.02){ vec3 p=P-R*(P.y/R.y); float r2=dot(p.xz,p.xz); G+=spec*vec3(1.,.60,.24)*(.34*exp(-r2*1.1)+.07*exp(-r2*.30))*mix(.6,1.25,sharp)*(1.-uOpen); } return; }
  vec3 w=R*9.; float d=smoothstep(.30,.02,length(fract(w)-.5))*step(.55,h1(floor(w))); U=uMir<0.?vec3(0.):spec*vec3(1.,.60,.27)*under(P,R)*(.20+1.5*d*sharp)*(1.-cap)*exp(-P.y*.35)*(1.-uOpen);
}
`;

export function baubleMaterials() {
  const mk = (mirror: boolean) =>
    material({
      mirror,
      vertex: /* glsl */ `
in vec2 aQ; in vec4 aB,aCol; in vec3 aL0,aL1,aL2,aL3;
flat out vec4 vB,vCol; flat out vec3 l0,l1,l2,l3; out vec3 vP;
void main(){ vB=aB; vCol=aCol; l0=aL0; l1=aL1; l2=aL2; l3=aL3; if(aB.w<=0.){ vP=vec3(0.); vIce=1.; gl_Position=vec4(2.,2.,2.,1.); return; }
  vec3 c=aB.xyz; float d=length(uEye-c); vec3 V=(uEye-c)/d,X=normalize(cross(vec3(0,1,0),V)),Y=cross(V,X);
  vP=c+V*aB.w+(X*aQ.x+Y*aQ.y)*aB.w*1.04; gl_Position=place(vP); }`,
      fragment: /* glsl */ `
flat in vec4 vB,vCol; flat in vec3 l0,l1,l2,l3; in vec3 vP; uniform mat4 uVP; uniform float uSnow;
${BALL}
void main(){
  vec3 D=normalize(vP-uEye),oc=vP-vB.xyz; float b=dot(oc,D); vec3 m=oc-b*D; float h=vB.w*vB.w-dot(m,m); if(h<0.) discard;
  vec3 P=vP+D*(-b-sqrt(h)); vec4 cl=uVP*vec4(P.x,P.y*uMir,P.z,1.); gl_FragDepth=clamp(cl.z/cl.w*.5+.5,0.,1.);
  vec3 S,G,U; ball(vB,vCol,vB.xyz,P,D,l0,l1,l2,l3,uSnow,S,G,U); if(uMir<0.) put(S,G); else put2(S,G,U); }`,
    });
  return { main: mk(false), mirror: mk(true) };
}

/** Métal doré d'une attache : lumière froide, puis chaude. */
export const GILT = /* glsl */ `
void gilt(vec3 P,vec3 N,out vec3 S,out vec3 G){ vec3 V=normalize(uEye-P); if(dot(N,V)<0.) N=-N; vec3 R=reflect(-V,N); float sh=moonVis(P+N*.01,uJ2);
  vec3 env=mix(vec3(.020,.034,.075),vec3(.006,.012,.036),smoothstep(0.,.8,R.y));
  S=vec3(1.7,.60,.20)*(env*1.6+uMoonC*sh*(pow(max(0.,dot(R,uMoonL)),40.)*.9+max(0.,dot(N,uMoonL))*.12));
  vec4 L=warmAt(P); float nl=.5+.5*dot(N,L.yzw/max(L.x,1e-3)); G=vec3(.95,.62,.22)*uWarm*toneAt(P)*L.x*nl*uK*1.9; }
`;

export function capMaterial() {
  return material({
    params: { side: T.DoubleSide },
    vertex: 'in vec3 position; in vec3 normal; in vec4 aB; out vec3 vP; out vec3 vN; void main(){ vP=aB.xyz+position*aB.w; vN=normal; gl_Position=place(vP); }',
    fragment: /* glsl */ `in vec3 vP; in vec3 vN; ${NOISE}${LIGHT}${GILT} void main(){ vec3 S,G; gilt(vP,normalize(vN),S,G); put(S,G); }`,
  });
}
