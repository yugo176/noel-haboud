import * as T from 'three';
import { LIGHT, NOISE } from '../render/glsl';
import { material } from '../render/shared';
import type { TreeFile } from './data';

/** Rameaux : rubans tournés vers l'écran, ombrés comme des cylindres. */
export function ribbonGeometry(tree: TreeFile): T.BufferGeometry {
  const { tubePos, tubeCount, tubeRad, tubeSky, quant } = tree;
  const rings = tubeRad.length;
  const pos = new Float32Array(rings * 2 * 4);
  const dir = new Float32Array(rings * 2 * 4);
  const idx: number[] = [];
  const at = (i: number, k: number) => quant.lo[k]! + (tubePos[i * 3 + k]! / 65535) * quant.size;
  let first = 0;
  for (const n of tubeCount) {
    for (let j = 0; j < n; j++) {
      const i = first + j;
      const a = first + Math.max(0, j - 1);
      const b = first + Math.min(n - 1, j + 1);
      const d = [0, 1, 2].map((k) => at(b, k) - at(a, k));
      const l = Math.hypot(d[0]!, d[1]!, d[2]!) || 1;
      for (let s = 0; s < 2; s++) {
        const o = (i * 2 + s) * 4;
        pos.set([at(i, 0), at(i, 1), at(i, 2), ((tubeRad[i]! / 255) * 0.03) * (s ? 1 : -1)], o);
        dir.set([d[0]! / l, d[1]! / l, d[2]! / l, tubeSky[i]! / 255], o);
      }
      if (j) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2 - 1, i * 2 + 1, i * 2);
    }
    first += n;
  }
  const g = new T.BufferGeometry();
  g.setAttribute('aPos', new T.BufferAttribute(pos, 4));
  g.setAttribute('aDir', new T.BufferAttribute(dir, 4));
  g.setIndex(idx);
  return g;
}

/** Tronc : un vrai tube, avec l'écorce calculée dans le shader. */
export function trunkGeometry(tree: TreeFile): T.BufferGeometry {
  const sides = 28;
  const pos: number[] = [];
  const dir: number[] = [];
  const idx: number[] = [];
  // Le pied s'évase en racines : la neige le cache, mais on le voit de l'autre côté.
  const [low, next] = [tree.trunk[0]!, tree.trunk[1]!];
  const foot = [0, 0.012, 0.028, 0.05, 0.08, 0.12, 0.17].map((y): [number, number, number, number] => {
    const k = (y - low[1]) / (next[1] - low[1]);
    return [low[0] + (next[0] - low[0]) * k, y, low[2] + (next[2] - low[2]) * k, 0.047];
  });
  [...foot, ...tree.trunk.filter((t) => t[1] > 0.2)].forEach(([x, y, z, width], j) => {
    for (let s = 0; s <= sides; s++) {
      const a = (s / sides) * Math.PI * 2;
      const flare = 0.034 * Math.exp(-Math.max(0, y) * 17);
      const r = width + flare * (0.7 + 0.42 * Math.cos(a * 5 + 0.8) + 0.22 * Math.cos(a * 3 + 2));
      pos.push(x + Math.cos(a) * r, y, z + Math.sin(a) * r, 0);
      dir.push(Math.cos(a), flare * 17, Math.sin(a), 0.35);
      if (j && s) {
        const o = j * (sides + 1) + s;
        idx.push(o - 1, o, o - sides - 2, o, o - sides - 1, o - sides - 2);
      }
    }
  });
  const g = new T.BufferGeometry();
  g.setAttribute('aPos', new T.Float32BufferAttribute(pos, 4));
  g.setAttribute('aDir', new T.Float32BufferAttribute(dir, 4));
  g.setIndex(idx);
  return g;
}

const VERTEX = /* glsl */ `
in vec4 aPos; in vec4 aDir; uniform float uTube; out vec3 vP; out vec3 vN; out vec3 vB; out float vSky;
void main(){
  vec3 P=aPos.xyz; vSky=aDir.w;
  if(uTube>.5){ vN=aDir.xyz; vB=vec3(0.); }
  else { vec3 V=normalize(uEye-P); vec3 s=normalize(cross(aDir.xyz,V)); vB=s*sign(aPos.w); vN=cross(s,aDir.xyz); if(dot(vN,V)<0.) vN=-vN; P+=s*aPos.w; }
  vP=P; gl_Position=place(P);
}`;

const FRAGMENT = /* glsl */ `
in vec3 vP; in vec3 vN; in vec3 vB; in float vSky; uniform float uTube,uSnow;
${NOISE}${LIGHT}
void main(){
  float s=length(vB); vec3 N=uTube>.5?normalize(vN):normalize(vN*sqrt(max(0.,1.-s*s))+vB);
  float bark=n3(vP*vec3(60.,14.,60.))*.6+n3(vP*vec3(150.,60.,150.))*.4;
  vec3 alb=mix(vec3(.045,.034,.026),vec3(.13,.105,.085),bark);
  float cap=uSnow*smoothstep(.45,.75,N.y+.3*bark)*smoothstep(.25,.6,vSky)*(1.-uTube); alb=mix(alb,vec3(.6,.66,.74),cap);
  float sh=moonVis(vP+N*.004,uJ2),m=max(0.,dot(N,uMoonL));
  vec3 S=alb*(uAmb*(.6+.4*N.y)*(.10+.9*vSky)+uMoonC*m*sh);
  vec4 L=warmAt(vP); float nl=.5+.5*dot(N,L.yzw/max(L.x,1e-3)); vec3 G=alb*uWarm*toneAt(vP)*L.x*nl*uK*.8; if(uMir<0.){ S*=mix(1.,.4,below()); G*=mix(1.,.3,below()); }
  // L'or posé sur la glace éclaire le pied du sapin vert, même à travers elle quand on la traverse.
  float gold=uMir>0.?(uSide>.5?1.-.6*uOpen:0.):(uThrough<.5?.4*uOpen:0.); G+=alb*vec3(1.,.62,.26)*1.5*gold*exp(-max(vP.y,0.)*5.-dot(vP.xz,vP.xz)*1.2)*(.55+.45*bark)*mix(.35,1.,smoothstep(.0,.05,vP.y));
  put(S,G);
}`;

export function woodMaterials() {
  const params = { side: T.DoubleSide };
  const mk = (tube: number, mirror: boolean) =>
    material({ vertex: VERTEX, fragment: FRAGMENT, uniforms: { uTube: { value: tube } }, mirror, params });
  return { ribbon: mk(0, false), trunk: mk(1, false), ribbonMirror: mk(0, true), trunkMirror: mk(1, true) };
}
