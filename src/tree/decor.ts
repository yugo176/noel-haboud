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
void main(){ float r=dot(q,q); if(r>1.) discard; vec3 c=mix(vec3(1.,.60,.26),vec3(1.,.88,.66),smoothstep(.8,.0,r));
  put(vec3(.012,.013,.016),c*(uMir<0.?2.3:6.)*vF*(1.25-.6*r)); }`,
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
      p.y -= 0.012 * Math.abs(Math.sin(u * (n - 1) * Math.PI)) + 0.007;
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
      { color: [0.95, 0.56, 0.15], finish: 0, share: 0.22 },
      { color: [0.86, 0.47, 0.11], finish: 2, share: 0.22 },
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
float lamp(vec3 P,vec3 R,vec3 l,float sharp){ vec3 d=l-P; float q=dot(d,d); return pow(max(0.,dot(R,d/sqrt(q))),sharp)*min(1.,.012/q); }
void main(){
  vec3 D=normalize(vP-uEye),oc=uEye-vB.xyz; float b=dot(oc,D),h=b*b-dot(oc,oc)+vB.w*vB.w; if(h<0.) discard;
  float t=-b-sqrt(h); vec3 P=uEye+D*t,N=(P-vB.xyz)/vB.w; vec4 cl=uVP*vec4(P.x,P.y*uMir,P.z,1.); gl_FragDepth=clamp(cl.z/cl.w*.5+.5,0.,1.);
  float fin=vCol.w; vec3 col=vCol.rgb,V=-D;
  if(fin>1.5){ vec3 q=floor(N*26.); N=normalize(N+.55*(vec3(h1(q),h1(q+5.3),h1(q+9.1))-.5)); }
  vec3 R=reflect(D,N); float nv=max(0.,dot(N,V)),F=pow(1.-nv,5.);
  vec3 Nd=normalize(vec3(vB.x,0.,vB.z)); float inside=smoothstep(.25,-.45,dot(R,Nd)); // côté sapin : sombre et vert
  float sh=moonVis(P+N*.006,uJ2);
  float sharp=fin<.5?1.:fin<1.5?.12:.5;
  vec3 env=mix(night(R),vec3(.006,.013,.009),inside*.85);
  if(fin>.5&&fin<1.5) env=mix(vec3(.018,.030,.066),vec3(.006,.010,.012),inside*.8);
  vec3 spec=mix(col,vec3(1.),.06+.80*F);
  float ml=max(0.,dot(R,uMoonL)); vec3 S=env*spec*1.25+spec*uMoonC*sh*(pow(ml,mix(24.,900.,sharp))*mix(.5,9.,sharp))+col*(uAmb*(.5+.5*N.y)*.16+uMoonC*sh*max(0.,dot(N,uMoonL))*.10);
  vec4 L=warmAt(P+N*.03); float nl=.5+.5*dot(N,L.yzw/max(L.x,1e-3)); float e=mix(26.,520.,sharp);
  float k=lamp(P,R,l0,e)+lamp(P,R,l1,e)+lamp(P,R,l2,e)+lamp(P,R,l3,e);
  vec3 q=R*7.+vB.xyz*31.; vec3 c=fract(q)-.5; float far=smoothstep(.16,.02,length(c))*step(.72,h1(floor(q)))*inside; // guirlandes plus lointaines
  vec3 G=col*uWarm*L.x*uK*(.10+.22*nl)+spec*vec3(1.,.74,.42)*(k*mix(.9,16.,sharp)+far*.55*sharp)+spec*vec3(1.,.55,.22)*L.x*uK*.10*(1.-.5*nv);
  float cap=uSnow*step(.35,fract(vB.x*91.7))*smoothstep(.80,.88,N.y+.16*(n3(P*55.)-.5)+.10*(n3(P*140.)-.5)+.05*fract(vB.z*57.)); // un peu de neige sur le dessus
  if(cap>0.){ vec3 a=vec3(.80,.85,.92); S=mix(S,a*(uAmb*.85+uMoonC*max(0.,dot(N,uMoonL))*sh*.8),cap); G=mix(G,vec3(.9,.8,.62)*uWarm*L.x*nl*uK*.6,cap); }
  put(S,G);
}`,
    });
  return { uSnow, main: mk(false), mirror: mk(true) };
}

/** Attaches dorées : un petit cylindre et son anneau, par boule. */
export function capGeometry(list: [number, number, number, number][]): T.BufferGeometry {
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
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('normal', new T.Float32BufferAttribute(nor, 3));
  g.setIndex(idx);
  return g;
}

/* ---------- étoile ---------- */

/** Étoile à cinq branches, taillée en facettes sur ses deux faces. */
export function starGeometry(height: number): T.BufferGeometry {
  const pos: number[] = [];
  const R = 0.150;
  const r = 0.060;
  const depth = 0.036;
  const c = height + 0.135;
  const p = (i: number): [number, number] => {
    const a = (i * Math.PI) / 5 + Math.PI / 2;
    const k = i % 2 ? r : R;
    return [Math.cos(a) * k, Math.sin(a) * k];
  };
  const push = (x: number, y: number, z: number) => pos.push(x, c + y, z);
  for (let i = 0; i < 10; i++) {
    const [x0, y0] = p(i);
    const [x1, y1] = p(i + 1);
    push(0, 0, depth); push(x0, y0, 0); push(x1, y1, 0);
    push(0, 0, -depth); push(x1, y1, 0); push(x0, y0, 0);
  }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.computeVertexNormals();
  return g;
}

export function goldMaterial(kind: 'star' | 'cap', mirror: boolean, starY = 0) {
  const star = kind === 'star';
  return material({
    mirror,
    uniforms: { uStar: { value: starY } },
    params: { side: T.DoubleSide },
    vertex: `in vec3 position; in vec3 normal; out vec3 vP; out vec3 vN;
${star ? 'vec3 turn(vec3 v){ vec2 e=normalize(uEye.xz+vec2(1e-4)); float c=e.y*.94-e.x*.342,s=e.x*.94+e.y*.342; return vec3(v.x*c+v.z*s,v.y,-v.x*s+v.z*c); }' : 'vec3 turn(vec3 v){ return v; }'}
void main(){ vP=turn(position); vN=turn(normal); gl_Position=place(vP); }`,
    fragment: /* glsl */ `
in vec3 vP; in vec3 vN; uniform float uStar; ${NOISE}${LIGHT}
void main(){ vec3 V=normalize(uEye-vP),N=normalize(vN); if(dot(N,V)<0.) N=-N; vec3 R=reflect(-V,N); const vec3 gold=vec3(.95,.62,.22);
  vec3 env=mix(vec3(.020,.034,.075),vec3(.006,.012,.036),smoothstep(0.,.8,R.y)); float sh=moonVis(vP+N*.01,uJ2);
  vec3 S=gold*(env*1.6+uMoonC*sh*(pow(max(0.,dot(R,uMoonL)),${star ? '14.' : '40.'})*.9+max(0.,dot(N,uMoonL))*.12));
  vec4 L=warmAt(vP); vec3 G;
  ${star
    ? 'float f=max(0.,dot(N,normalize(V*.7+vec3(.45,.65,.1)))); vec2 k=vec2(length(vP.xz),vP.y-uStar); float core=exp(-dot(k,k)*120.); G=mix(vec3(1.,.50,.13),vec3(1.,.80,.46),f*f)*(.34+1.5*f*f*f+1.5*core);'
    : 'float nl=.5+.5*dot(N,L.yzw/max(L.x,1e-3)); G=gold*uWarm*L.x*nl*uK*1.5;'}
  put(S,G); }`,
  });
}
