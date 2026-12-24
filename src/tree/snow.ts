import * as T from 'three';
import { LIGHT, NOISE } from '../render/glsl';
import { material } from '../render/shared';
import type { TreeFile } from './data';

export function snowGeometry(tree: TreeFile): T.BufferGeometry {
  const n = tree.snowSky.length;
  const mix = new Int8Array(n * 4);
  for (let i = 0; i < n; i++) {
    mix[i * 4] = tree.snowNor[i * 2]!;
    mix[i * 4 + 1] = tree.snowNor[i * 2 + 1]!;
    mix[i * 4 + 2] = tree.snowSky[i]! >> 1;
  }
  const pos = new Uint16Array(n * 4);
  for (let i = 0; i < n; i++) for (let k = 0; k < 3; k++) pos[i * 4 + k] = tree.snowPos[i * 3 + k]!;
  const g = new T.BufferGeometry();
  g.setAttribute('aPos', new T.BufferAttribute(pos, 4, true));
  g.setAttribute('aMix', new T.BufferAttribute(mix, 4, true));
  g.setIndex(new T.BufferAttribute(tree.snowIdx, 1));
  return g;
}

/** Éclairage de la neige : commun aux branches, à l'îlot et aux rives. */
export const SNOW_LIGHT = /* glsl */ `
/** N : normale ; sky : part de ciel visible ; warm : force de la lumière des ampoules. */
uniform highp sampler3D uGrain;
/** Relief fin : grumeaux d'un centimètre et grains de quelques millimètres. Quatrième valeur : le bruit lui-même. */
vec4 snowGrain(vec3 P){ vec4 a=texture(uGrain,P*7.3),b=texture(uGrain,P.zxy*23.); return vec4((a.rgb-.5)*.75+(b.gbr-.5)*.75,.62*a.a+.38*b.a); }
vec3 snowBump(vec3 P,vec3 N,float k){ return normalize(N-snowGrain(P).rgb*k); }
void snowLit(vec3 P,vec3 N,float sky,float sh,vec3 V,out vec3 S,out vec3 G){
  const vec3 alb=vec3(.80,.85,.92);
  float d=dot(N,uMoonL),m=max(0.,(d+.22)/1.22);
  // La neige laisse passer un peu de lumière : les ombres restent bleues et douces.
  vec3 through=uMoonC*vec3(.30,.55,1.)*.16*smoothstep(-.9,.4,d)*(.35+.65*sh);
  S=alb*(uAmb*(.55+.45*N.y)*(.14+.96*sky)+uMoonC*m*m*sh*.92+through*sky);
  // Cristaux : quelques grains renvoient la lune vers l'œil.
  vec3 c=floor(P*330.); float h=h1(c);
  if(h>.975){ vec3 n=normalize(N+1.3*(fract(vec3(h*917.3,h*3571.7,h*8191.1))-.5)); S+=uMoonC*sh*pow(max(0.,dot(n,normalize(uMoonL+V))),90.)*9.*sky; }
  // Les ampoules éclairent aussi la neige par derrière, au travers : une fois le sapin allumé, ses ombres perdent leur bleu trop vif.
  vec4 L=warmAt(P+N*.012); float nl=.5+.5*dot(N,L.yzw/max(L.x,1e-3));
  float e=L.x*uK; G=vec3(.97,.615,.245)*toneAt(P)*mix(nl*nl,1.,.36)*.60*e/(1.+.34*e);
}
`;

const VERTEX = /* glsl */ `
in vec4 aPos; in vec4 aMix; uniform vec3 uLo; uniform float uSize; out vec3 vP; out vec3 vN; out float vSky;
void main(){ vP=uLo+aPos.xyz*uSize; vN=octD(aMix.xy); vSky=aMix.z; gl_Position=place(vP); }`;

const FRAGMENT = /* glsl */ `
in vec3 vP; in vec3 vN; in float vSky;
${NOISE}${LIGHT}${SNOW_LIGHT}
void main(){
  // Le dessous s'effrite en grains : on voit les aiguilles au travers.
  vec3 N=normalize(vN); vec4 g=snowGrain(vP); if(texture(uGrain,vP*38.).a<.5+.62*(-.42-N.y)) discard;
  N=normalize(N-g.rgb*.8); vec3 V=normalize(uEye-vP); vec3 S,G;
  snowLit(vP,N,vSky,moonVis(vP+N*.006,uJ2),V,S,G); put(S,G);
}`;

export function snowMaterials(tree: TreeFile) {
  const uniforms = { uLo: { value: new T.Vector3(...tree.quant.lo) }, uSize: { value: tree.quant.size } };
  return {
    main: material({ vertex: VERTEX, fragment: FRAGMENT, uniforms, params: { side: T.FrontSide } }),
    // Vue à travers la glace, depuis l'autre côté.
    mirror: material({ vertex: VERTEX, fragment: FRAGMENT, uniforms, mirror: true, params: { side: T.DoubleSide } }),
    depth: material({
      vertex: 'in vec4 aPos; uniform vec3 uLo; uniform float uSize; void main(){ gl_Position=place(uLo+aPos.xyz*uSize); }',
      fragment: 'void main(){ oS=vec4(1.); oG=vec4(1.); }',
      uniforms,
      params: { side: T.DoubleSide },
    }),
  };
}
