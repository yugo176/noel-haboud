import * as T from 'three';
import { LIGHT, NOISE } from '../render/glsl';
import { material } from '../render/shared';
import type { TreeFile } from './data';

/** Quatre sommets et deux triangles par aiguille, seize octets par sommet. */
export function needleGeometry(tree: TreeFile, count: number): T.BufferGeometry {
  const u16 = new Uint16Array(count * 16);
  const i8 = new Int8Array(count * 16);
  const u8 = new Uint8Array(count * 16);
  const { needlePos: p, needleDir: d, needleMisc: m } = tree;
  let h = 1;
  for (let i = 0; i < count; i++) {
    h = (Math.imul(h, 1664525) + 1013904223) >>> 0;
    for (let c = 0; c < 4; c++) {
      const o = (i * 4 + c) * 4;
      u16[o] = p[i * 3]!;
      u16[o + 1] = p[i * 3 + 1]!;
      u16[o + 2] = p[i * 3 + 2]!;
      u16[o + 3] = m[i * 5]! * 257;
      i8[o] = d[i * 2]!;
      i8[o + 1] = d[i * 2 + 1]!;
      i8[o + 2] = m[i * 5 + 1]! >> 1;
      u8[o] = m[i * 5 + 2]!;
      u8[o + 1] = m[i * 5 + 3]!;
      u8[o + 2] = m[i * 5 + 4]!;
      u8[o + 3] = h >>> 24;
    }
  }
  const idx = new Uint32Array(count * 6);
  for (let i = 0; i < count; i++) idx.set([i * 4, i * 4 + 1, i * 4 + 2, i * 4 + 1, i * 4 + 3, i * 4 + 2], i * 6);
  const g = new T.BufferGeometry();
  g.setAttribute('aPos', new T.BufferAttribute(u16, 4, true));
  g.setAttribute('aDir', new T.BufferAttribute(i8, 4, true));
  g.setAttribute('aMix', new T.BufferAttribute(u8, 4, true));
  g.setIndex(new T.BufferAttribute(idx, 1));
  return g;
}

/** Les premières aiguilles d'un sapin : son reflet partage ses données. */
export function fewNeedles(full: T.BufferGeometry, count: number): T.BufferGeometry {
  const g = new T.BufferGeometry();
  for (const name of ['aPos', 'aDir', 'aMix']) g.setAttribute(name, full.getAttribute(name));
  g.setIndex(new T.BufferAttribute((full.index!.array as Uint32Array).slice(0, count * 6), 1));
  return g;
}

/**
 * Les mêmes aiguilles en un seul triangle chacune : un quart de calculs en moins, invisible pendant un mouvement.
 * Dans l'ordre du fichier, jamais mélangées : la puce lit la mémoire à la suite, et va deux fois plus vite.
 */
export function lightNeedles(full: T.BufferGeometry, count: number): T.BufferGeometry {
  const idx = new Uint32Array(count * 3);
  for (let i = 0; i < count; i++) {
    const n = i * 4;
    idx.set([n, n + 1, n + 2 + (i & 1)], i * 3);
  }
  const g = new T.BufferGeometry();
  for (const name of ['aPos', 'aDir', 'aMix']) g.setAttribute(name, full.getAttribute(name));
  g.setIndex(new T.BufferAttribute(idx, 1));
  return g;
}

const SHAPE = /* glsl */ `
in vec4 aPos; in vec3 aDir; in vec4 aMix;
uniform vec3 uLo; uniform float uSize,uFat,uLong,uCull;
vec3 T_,N_,P_; float along;
/** Reconstruit le coin d'une aiguille en losange, un peu tournée vers le regard. */
void needle(vec3 eye){
  vec3 base=uLo+aPos.xyz*uSize; float l=aPos.w*.09*uLong; T_=octD(aDir.xy);
  vec3 u=normalize(cross(abs(T_.y)>.9?vec3(1,0,0):vec3(0,1,0),T_)),v=cross(T_,u); float a=aDir.z*3.14159;
  vec3 side=u*cos(a)+v*sin(a); vec3 V=normalize(eye-base); vec3 f=normalize(cross(T_,V)); if(dot(side,f)<0.) side=-side;
  side=normalize(mix(side,f,.55)); N_=cross(side,T_); if(dot(N_,V)<0.) N_=-N_;
  int c=gl_VertexID&3; along=c<2?0.:1.; float s=(c&1)==0?-1.:1.;
  // Bords presque parallèles et bout arrondi, comme une vraie aiguille de sapin. Plus larges au cœur de l'arbre : elles bouchent les trous.
  float half_=l/uLong*.036*uFat*(c<2?1.:.55)*mix(2.2,1.,smoothstep(.02,.16,aMix.y));
  P_=base+T_*l*along+side*s*half_; N_=normalize(N_+side*s*.8);
}
`;

const VERTEX = /* glsl */ `
${NOISE}${LIGHT}
uniform float uSnow;
out vec3 vS; out vec3 vG;
${SHAPE}
void main(){
  // Aiguilles hors de l'image, ou cachées derrière l'arbre : inutile de les éclairer.
  vec3 b0=uLo+aPos.xyz*uSize; vec4 c0=uVP*vec4(b0.x,b0.y*uMir,b0.z,1.);
  if(abs(c0.y)>c0.w+.6||dot(b0.xz,normalize(uEye.xz))<uCull){ vS=vG=vec3(0.); vIce=1.; gl_Position=vec4(2.,2.,2.,1.); return; }
  needle(uEye); vec3 P=P_; float sky=aMix.x,see=aMix.y,frost=aMix.z*uSnow,rn=aMix.w;
  vec3 V=normalize(uEye-P);
  vec3 crown=normalize(vec3(P.x,.42*length(P.xz)+.03,P.z));
  vec3 N=normalize(mix(N_,crown,.5));
  // Aiguilles plus sombres et brunes à l'intérieur, plus claires au bout des rameaux.
  vec3 alb=mix(vec3(.026,.060,.040),vec3(.066,.135,.074),rn*rn*.65+.35*along); alb=mix(vec3(.020,.026,.018),alb,smoothstep(.02,.22,see));
  float powder=uSnow*smoothstep(.35,.95,sky*1.15+.5*fract(rn*7.31+P.x*9.)-.25)*smoothstep(.0,.6,N_.y+.35)*.5;
  float white=clamp(max(frost*(.05+.36*fract(rn*5.7)*fract(rn*5.7)),powder*.8),0.,.5); vec3 leaf=alb;
  alb=mix(alb,vec3(.60,.66,.74),white);
  float sh=uMir<0.&&uThrough<.5?.22:moonVis(P+T_*.004,uJ2);
  float tl=dot(T_,uMoonL),sn=sqrt(max(0.,1.-tl*tl)); float m=max(0.,(dot(N,uMoonL)+.35)/1.35);
  float back=pow(max(0.,dot(-V,uMoonL)),2.)*(1.-white);
  vec3 S=alb*(uAmb*(.42+.58*N.y*.5+.29)*(.10+1.05*sky)+uMoonC*sh*(m*m*.95*(.35+.65*sn)+back*.75));
  vec3 H=normalize(uMoonL+V); float th=dot(T_,H); S+=uMoonC*sh*pow(max(0.,1.-th*th),40.)*.018*sky;
  // De l'autre côté, le ciel vert dessine le bout des branches que les ampoules n'éclairent pas.
  if(uSide>.5&&uMir>0.) S+=mix(alb,vec3(.10,.13,.10),.35)*vec3(.16,.46,.34)*(1.-uOpen)*(.25+.75*sky)*(.45+.55*N.y)*smoothstep(.10,.60,see);
  vec4 L=warmAt(P); float nl=.5+.5*dot(N,L.yzw/max(L.x,1e-3));
  vec3 galb=mix(leaf*vec3(1.2,1.52,.95),alb,.4*white); // le givre éteint le vert : la lumière chaude le traverse
  vG=galb*uWarm*toneAt(P)*L.x*(.25+.75*nl)*uK*(.30+.70*see);
  if(uMir<0.) vG*=mix(vec3(1.),vec3(1.75,1.45,1.3)*(.35+.65*smoothstep(.05,.45,see)),below());
  vS=S; gl_Position=place(P);
}`;

const FRAGMENT = /* glsl */ `in vec3 vS; in vec3 vG; void main(){ put(vS,vG); }`;

const DEPTH_VERTEX = /* glsl */ `${SHAPE} void main(){ needle(uEye); gl_Position=place(P_); }`;

export function needleMaterials(tree: TreeFile) {
  const shape = { uLo: { value: new T.Vector3(...tree.quant.lo) }, uSize: { value: tree.quant.size }, uLong: { value: 1 }, uCull: { value: -9 } };
  const params = { side: T.DoubleSide };
  return {
    main: material({ vertex: VERTEX, fragment: FRAGMENT, uniforms: { ...shape, uFat: { value: 1.15 }, uCull: { value: -9 } }, params }),
    mirror: material({ vertex: VERTEX, fragment: FRAGMENT, uniforms: { ...shape, uFat: { value: 3.1 }, uLong: { value: 1.3 }, uCull: { value: -9 } }, mirror: true, params }),
    thick: material({ vertex: VERTEX, fragment: FRAGMENT, uniforms: { ...shape, uFat: { value: 2.4 }, uSnow: { value: 1 } }, params }),
    depth: material({ vertex: DEPTH_VERTEX, fragment: 'void main(){ oS=vec4(1.); oG=vec4(1.); }', uniforms: { ...shape, uFat: { value: 1 } }, params }),
  };
}
