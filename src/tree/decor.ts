import * as T from 'three';
import { LIGHT, NOISE } from '../render/glsl';
import { material } from '../render/shared';
import type { TreeFile } from './data';

const quad = () => {
  const g = new T.InstancedBufferGeometry();
  g.setAttribute('aQ', new T.Float32BufferAttribute([-1, -1, 1, -1, -1, 1, 1, 1], 2));
  g.setIndex([0, 1, 2, 1, 3, 2]);
  return g;
};

/* ---------- ampoules ---------- */

export function bulbGeometry(bulbs: Float32Array): T.InstancedBufferGeometry {
  const g = quad();
  g.setAttribute('aC', new T.InstancedBufferAttribute(bulbs, 3));
  g.instanceCount = bulbs.length / 3;
  return g;
}

export function bulbMaterial(mirror: boolean) {
  return material({
    mirror,
    vertex: /* glsl */ `
in vec2 aQ; in vec3 aC; uniform float uPx; out vec2 q; out float vF;
void main(){ q=aQ; float d=length(uEye-aC); float r=uMir<0.?.0125:.0088, rp=max(r,uPx*d*1.15); vF=r*r/(rp*rp);
  vec3 V=(uEye-aC)/d, X=normalize(cross(vec3(0,1,0),V)), Y=cross(V,X); gl_Position=place(aC+(X*aQ.x+Y*aQ.y)*rp+V*.006); }`,
    fragment: /* glsl */ `
in vec2 q; in float vF; uniform vec3 uWarm;
void main(){ float r=dot(q,q); if(r>1.) discard; vec3 c=mix(vec3(1.,.56,.22),uMir<0.?vec3(1.,.66,.32):vec3(1.,.80,.52),smoothstep(.8,.0,r));
  put(vec3(.012,.013,.016),c*(uMir<0.?1.1:3.4)*vF*(1.25-.6*r)); }`,
  });
}

/** Fil de la guirlande : un ruban fin, posé sur les branches. */
export function wireGeometry(tree: TreeFile): T.BufferGeometry {
  const pos: number[] = [];
  const dir: number[] = [];
  const idx: number[] = [];
  let first = 0;
  for (const n of tree.wires) {
    const P = (i: number) => new T.Vector3().fromArray(tree.bulbs, (first + Math.max(0, Math.min(n - 1, i))) * 3);
    const curve = new T.CatmullRomCurve3(Array.from({ length: n }, (_, i) => P(i)), false, 'centripetal');
    const steps = n * 3;
    const base = pos.length / 4;
    for (let i = 0; i <= steps; i++) {
      const u = i / steps;
      const p = curve.getPoint(u);
      const d = curve.getTangent(u);
      const k = Math.min(n - 2, Math.floor(u * (n - 1)));
      const gap = P(k).distanceTo(P(k + 1));
      p.y -= Math.min(0.07, 0.006 + 0.9 * gap * gap) * Math.abs(Math.sin(u * (n - 1) * Math.PI)) + 0.007;
      for (const s of [-1, 1]) {
        pos.push(p.x, p.y, p.z, s * 0.0022);
        dir.push(d.x, d.y, d.z, 0.4);
      }
      if (i) {
        const o = base + i * 2;
        idx.push(o - 2, o - 1, o, o - 1, o + 1, o);
      }
    }
    first += n;
  }
  const g = new T.BufferGeometry();
  g.setAttribute('aPos', new T.Float32BufferAttribute(pos, 4));
  g.setAttribute('aDir', new T.Float32BufferAttribute(dir, 4));
  g.setIndex(idx);
  return g;
}

/* ---------- boules ---------- */

export interface Palette {
  name: string;
  /** Teinte, puis finition : 0 miroir, 1 satin, 2 pailletée. */
  balls: { color: [number, number, number]; finish: number; share: number }[];
}

export const PALETTES: Palette[] = [
  {
    name: 'Rouge et or',
    balls: [
      { color: [0.62, 0.01, 0.018], finish: 0, share: 0.34 },
      { color: [0.44, 0.006, 0.014], finish: 1, share: 0.22 },
      { color: [1.0, 0.63, 0.18], finish: 0, share: 0.22 },
      { color: [0.92, 0.55, 0.14], finish: 2, share: 0.22 },
    ],
  },
];

export function baubleGeometry(list: [number, number, number, number][], palette: Palette, bulbs: Float32Array): T.InstancedBufferGeometry {
  const g = quad();
  const n = list.length;
  const a = new Float32Array(n * 4);
  const col = new Float32Array(n * 4);
  const lights = [0, 1, 2, 3].map(() => new Float32Array(n * 3));
  list.forEach(([x, y, z, r], i) => {
    const c = [x, y - r - r * 0.32, z];
    a.set([...c, r] as number[], i * 4);
    let u = (Math.sin(i * 78.233 + 4.1) * 43758.5453) % 1;
    if (u < 0) u += 1;
    let pick = palette.balls[0]!;
    for (const b of palette.balls) {
      pick = b;
      if ((u -= b.share) < 0) break;
    }
    col.set([...pick.color, pick.finish], i * 4);
    // Chaque boule connaît ses quatre ampoules les plus proches : ce sont ses vrais reflets.
    const near: [number, number][] = [];
    for (let b = 0; b < bulbs.length; b += 3) near.push([(bulbs[b]! - c[0]!) ** 2 + (bulbs[b + 1]! - c[1]!) ** 2 + (bulbs[b + 2]! - c[2]!) ** 2, b]);
    near.sort((p, q) => p[0] - q[0]);
    lights.forEach((l, k) => l.set(bulbs.subarray(near[k]![1], near[k]![1] + 3), i * 3));
  });
  g.setAttribute('aB', new T.InstancedBufferAttribute(a, 4));
  g.setAttribute('aCol', new T.InstancedBufferAttribute(col, 4));
  lights.forEach((l, k) => g.setAttribute(`aL${k}`, new T.InstancedBufferAttribute(l, 3)));
  g.instanceCount = n;
  return g;
}

export function baubleMaterials() {
  const uSnow = { value: 1 };
  const mk = (mirror: boolean) =>
    material({
      mirror,
      uniforms: { uSnow: mirror ? { value: 0 } : uSnow },
      vertex: /* glsl */ `
in vec2 aQ; in vec4 aB,aCol; in vec3 aL0,aL1,aL2,aL3;
flat out vec4 vB,vCol; flat out vec3 l0,l1,l2,l3; out vec3 vP;
void main(){ vB=aB; vCol=aCol; l0=aL0; l1=aL1; l2=aL2; l3=aL3; vec3 c=aB.xyz; float d=length(uEye-c); vec3 V=(uEye-c)/d,X=normalize(cross(vec3(0,1,0),V)),Y=cross(V,X);
  vP=c+V*aB.w+(X*aQ.x+Y*aQ.y)*aB.w*1.04; gl_Position=place(vP); }`,
      fragment: /* glsl */ `
flat in vec4 vB,vCol; flat in vec3 l0,l1,l2,l3; in vec3 vP; uniform mat4 uVP; uniform float uSnow;
${NOISE}${LIGHT}
vec3 night(vec3 R){ // ce que la boule voit autour d'elle : ciel, lisière, glace
  vec3 c=mix(vec3(.030,.055,.12),vec3(.006,.012,.036),smoothstep(.02,.8,R.y)); c=mix(vec3(.007,.012,.024),c,smoothstep(-.08,.26,R.y+.10*n2(vec2(atan(R.z,R.x)*7.,1.))));
  return mix(vec3(.013,.022,.048),c,smoothstep(-.42,.02,R.y)); }
float lamp(vec3 P,vec3 R,vec3 l,float sharp){ vec3 d=l-P; float q=dot(d,d); return pow(max(0.,dot(R,d/sqrt(q))),sharp)*min(1.,.030/q); }
/** Vers le bas, la boule voit le sapin déjà allumé sous la glace. */
float under(vec3 P,vec3 R){ if(R.y>-.02) return 0.; float t=max(-P.y/R.y,-dot(P.xz,R.xz)/max(dot(R.xz,R.xz),1e-4)); vec3 p=P+R*t; float r=1.05*clamp(1.+p.y/2.75,0.,1.); return smoothstep(r+.35,r*.3,length(p.xz)); }
void main(){
  vec3 D=normalize(vP-uEye),oc=vP-vB.xyz; float b=dot(oc,D); vec3 m=oc-b*D; float h=vB.w*vB.w-dot(m,m); if(h<0.) discard;
  float t=-b-sqrt(h); vec3 P=vP+D*t,N=(P-vB.xyz)/vB.w; vec4 cl=uVP*vec4(P.x,P.y*uMir,P.z,1.); gl_FragDepth=clamp(cl.z/cl.w*.5+.5,0.,1.);
  float fin=vCol.w; vec3 col=vCol.rgb,V=-D;
  if(fin>1.5){ vec3 q=floor(N*26.); N=normalize(N+.55*(vec3(h1(q),h1(q+5.3),h1(q+9.1))-.5)); }
  vec3 R=reflect(D,N); float nv=clamp(dot(N,V),0.,1.),F=pow(1.-nv,5.);
  vec3 Nd=normalize(vec3(vB.x,0.,vB.z)); float inside=smoothstep(.25,-.45,dot(R,Nd)); // côté sapin : sombre et vert
  float sh=moonVis(P+N*.006,uJ2);
  float sharp=fin<.5?1.:fin<1.5?.12:.5;
  vec3 env=mix(night(R),vec3(.006,.013,.009),inside*.85);
  if(fin>.5&&fin<1.5) env=mix(vec3(.018,.030,.066),vec3(.006,.010,.012),inside*.8);
  float gold=smoothstep(.15,.45,col.g); vec3 tint=mix(vec3(1.75,.92,.85),vec3(1.64,1.0,.66),gold),amber=mix(vec3(1.),vec3(1.,1.16,1.1),gold);
  vec3 spec=mix(col*amber,vec3(1.),.06+.80*F),cool=mix(col*tint,vec3(1.),.05+.80*F);
  float ml=max(0.,dot(R,uMoonL)); vec3 S=env*cool*1.7+cool*uMoonC*sh*(pow(ml,mix(24.,900.,sharp))*mix(.5,9.,sharp))+col*tint*(uAmb*(.5+.5*N.y)*.22+uMoonC*sh*max(0.,dot(N,uMoonL))*.12);
  vec4 L=warmAt(P+N*.03); float nl=.5+.5*dot(N,L.yzw/max(L.x,1e-3)); float e=mix(26.,uMir<0.?60.:190.,sharp);
  float k=lamp(P,R,l0,e)+lamp(P,R,l1,e)+lamp(P,R,l2,e)+lamp(P,R,l3,e);
  vec3 q=R*7.+vB.xyz*31.; vec3 c=fract(q)-.5; float far=smoothstep(.16,.02,length(c))*step(.72,h1(floor(q)))*inside; // guirlandes plus lointaines
  float seen=warmAt(P+R*.16).x*mix(.35,1.,inside);
  vec3 G=col*amber*uWarm*L.x*uK*(.10+.22*nl)*mix(1.,.40,sharp)+spec*vec3(1.,.74,.42)*(k*mix(.9,uMir<0.?1.85:5.8,sharp)+far*1.6*sharp)+spec*vec3(1.,.55,.22)*uK*mix(L.x*.10*(1.-.5*nv),seen*.30,sharp);
  float cap=uSnow*step(.35,fract(vB.x*91.7))*smoothstep(.80,.88,N.y+.16*(n3(P*55.)-.5)+.10*(n3(P*140.)-.5)+.05*fract(vB.z*57.)); // un peu de neige sur le dessus
  if(cap>0.){ vec3 a=vec3(.80,.85,.92); S=mix(S,a*(uAmb*.85+uMoonC*max(0.,dot(N,uMoonL))*sh*.8),cap); G=mix(G,vec3(.9,.8,.62)*uWarm*L.x*nl*uK*.6,cap); }
  if(uMir<0.) put(S,G);
  else { vec3 w=R*9.; float d=smoothstep(.30,.02,length(fract(w)-.5))*step(.55,h1(floor(w))); put2(S,G,spec*vec3(1.,.60,.27)*under(P,R)*(.20+1.5*d*sharp)*(1.-cap)*exp(-P.y*.35)); }
}`,
    });
  return { uSnow, main: mk(false), mirror: mk(true) };
}

/** Attaches dorées : un petit cylindre et son anneau, par boule. */
export function capGeometry(list: [number, number, number, number][], height: number): T.BufferGeometry {
  const pos: number[] = [];
  const nor: number[] = [];
  const idx: number[] = [];
  const ring = (cx: number, cy: number, cz: number, r: number, y0: number, y1: number, r1: number) => {
    const o = pos.length / 3;
    const n = 10;
    for (let i = 0; i <= n; i++) {
      const a = (i / n) * Math.PI * 2;
      const c = Math.cos(a);
      const s = Math.sin(a);
      pos.push(cx + c * r, cy + y0, cz + s * r, cx + c * r1, cy + y1, cz + s * r1);
      nor.push(c, 0.25, s, c, 0.25, s);
      if (i) idx.push(o + i * 2 - 2, o + i * 2 - 1, o + i * 2, o + i * 2 - 1, o + i * 2 + 1, o + i * 2);
    }
  };
  for (const [x, y, z, r] of list) {
    const top = y - r * 0.32;
    ring(x, top, z, r * 0.24, -r * 0.05, r * 0.14, r * 0.22);
    ring(x, top, z, r * 0.22, r * 0.14, r * 0.17, r * 0.03);
    ring(x, top, z, 0.0012, r * 0.15, r * 0.42, 0.0012);
  }
  ring(0, height, 0, 0.012, -0.06, 0.04, 0.007); // la douille qui porte l'étoile
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/* ---------- étoile ---------- */

/** Hauteur du centre de l'étoile au-dessus de la pointe du sapin. */
export const STAR_LIFT = 0.092;

/** Étoile à cinq branches, comme une lanterne : dix pans de verre tenus par des arêtes dorées. */
export function starGeometry(height: number): T.BufferGeometry {
  const pos: number[] = [];
  const line: number[] = [];
  const R = 0.152;
  const r = 0.066;
  const depth = 0.044;
  const c = height + STAR_LIFT;
  const s36 = Math.sin(Math.PI / 5);
  const rim = (R * r * s36) / Math.hypot(R - r * Math.cos(Math.PI / 5), r * s36);
  // Distances en mètres au contour, à l'arête et au creux : elles servent à dessiner l'armature.
  const push = (i: number, z: number) => {
    if (i < 0) {
      pos.push(0, c, z);
      line.push(rim, 0, 0);
      return;
    }
    const a = (i * Math.PI) / 5 + Math.PI / 2;
    const k = i % 2 ? r : R;
    pos.push(Math.cos(a) * k, c + Math.sin(a) * k, 0);
    line.push(0, i % 2 ? r * s36 : 0, i % 2 ? 0 : R * s36);
  };
  for (let i = 0; i < 10; i++) {
    push(-1, depth); push(i, 0); push(i + 1, 0);
    push(-1, -depth); push(i + 1, 0); push(i, 0);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('aLine', new T.Float32BufferAttribute(line, 3));
  g.computeVertexNormals();
  return g;
}

export function starMaterial(mirror: boolean, starY: number) {
  return material({
    mirror,
    uniforms: { uStar: { value: starY } },
    params: { side: T.DoubleSide },
    // L'étoile se tourne vers celui qui la regarde, un peu de trois quarts.
    vertex: /* glsl */ `in vec3 position; in vec3 normal; in vec3 aLine; out vec3 vP; out vec3 vN; out vec3 vL;
vec3 turn(vec3 v){ vec2 e=normalize(uEye.xz+vec2(1e-4)); float c=e.y*.94-e.x*.342,s=e.x*.94+e.y*.342; return vec3(v.x*c+v.z*s,v.y,-v.x*s+v.z*c); }
void main(){ vP=turn(position); vN=turn(normal); vL=aLine; gl_Position=place(vP); }`,
    fragment: /* glsl */ `
in vec3 vP; in vec3 vN; in vec3 vL; uniform float uStar; ${NOISE}${LIGHT}
float bar(float d,float w){ return 1.-smoothstep(w*.75,w,d); }
void main(){ vec3 V=normalize(uEye-vP),N=normalize(vN); if(dot(N,V)<0.) N=-N; vec3 R=reflect(-V,N); float sh=moonVis(vP+N*.01,uJ2);
  float frame=max(bar(vL.x,.0062),max(bar(vL.y,.0032),bar(vL.z,.0022)));
  vec2 k=vec2(length(vP.xz),vP.y-uStar); float d2=dot(k,k),side=.5+.5*dot(N,normalize(vec3(V.z,.55,-V.x)));
  vec3 sky=mix(vec3(.040,.066,.135),vec3(.008,.015,.045),smoothstep(-.1,.8,R.y)); float moon=max(0.,dot(R,uMoonL)),fr=pow(max(0.,1.-max(0.,dot(N,V))),4.);
  // Éteinte : verre sombre où passe la lune, armature d'or pâle.
  vec3 glass=vec3(.010,.013,.022)+sky*(.55+1.2*fr)*(.45+.9*side)+uMoonC*sh*pow(moon,18.)*.55;
  vec3 metal=vec3(1.75,.72,.26)*(sky*(1.1+1.6*side)+uMoonC*sh*pow(moon,8.)*.35);
  // Allumée : le verre s'éclaire du centre vers les pointes.
  float core=exp(-d2*95.),far=exp(-d2*26.);
  vec3 hot=mix(vec3(1.,.42,.09),vec3(1.,.80,.47),core)*(.30+.95*far+1.35*core)*(.62+.62*side);
  vec3 warm=vec3(1.,.50,.14)*(.34+.5*core);
  put(mix(glass,metal,frame),mix(hot,warm,frame)); }`,
  });
}

/** Métal doré des attaches. */
export function capMaterial() {
  return material({
    params: { side: T.DoubleSide },
    vertex: 'in vec3 position; in vec3 normal; out vec3 vP; out vec3 vN; void main(){ vP=position; vN=normal; gl_Position=place(vP); }',
    fragment: /* glsl */ `
in vec3 vP; in vec3 vN; ${NOISE}${LIGHT}
void main(){ vec3 V=normalize(uEye-vP),N=normalize(vN); if(dot(N,V)<0.) N=-N; vec3 R=reflect(-V,N); float sh=moonVis(vP+N*.01,uJ2);
  vec3 env=mix(vec3(.020,.034,.075),vec3(.006,.012,.036),smoothstep(0.,.8,R.y));
  vec3 S=vec3(1.7,.60,.20)*(env*1.6+uMoonC*sh*(pow(max(0.,dot(R,uMoonL)),40.)*.9+max(0.,dot(N,uMoonL))*.12));
  vec4 L=warmAt(vP); float nl=.5+.5*dot(N,L.yzw/max(L.x,1e-3)); put(S,vec3(.95,.62,.22)*uWarm*L.x*nl*uK*1.9); }`,
  });
}
