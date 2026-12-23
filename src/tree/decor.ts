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
in vec2 aQ; in vec3 aC; uniform float uPx,uMix; uniform vec3 uTones[5]; out vec2 q; out float vF; flat out vec3 vT;
void main(){ q=aQ; vT=uMix>0.?uTones[gl_InstanceID%5]:vec3(0.); float d=length(uEye-aC); float r=mix(.0088,.0125,below()), rp=max(r,uPx*d*1.15); vF=r*r/(rp*rp);
  vec3 V=(uEye-aC)/d, X=normalize(cross(vec3(0,1,0),V)), Y=cross(V,X); gl_Position=place(aC+(X*aQ.x+Y*aQ.y)*rp+V*.006); }`,
    fragment: /* glsl */ `
in vec2 q; in float vF; flat in vec3 vT; uniform vec3 uWarm;
void main(){ float r=dot(q,q); if(r>1.) discard; vec3 c=mix(vec3(1.,.56,.22),mix(vec3(1.,.80,.52),vec3(1.,.66,.32),below()),smoothstep(.8,.0,r));
  if(vT.x>0.) c=uWarm*vT*mix(.9,.62,smoothstep(.8,.0,r))+vec3(.34)*smoothstep(.7,.0,r);
  put(vec3(.012,.013,.016),c*mix(3.4,1.1,below())*vF*(1.25-.6*r)); }`,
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
