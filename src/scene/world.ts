import * as T from 'three';
import { LIGHT, NOISE } from '../render/glsl';
import { material, mesh } from '../render/shared';
import { SNOW_LIGHT } from '../tree/snow';
import type { Layer } from './panorama';

const ICE = 29; // taille de l'image de la glace, en mètres

/** Ciel et lisière, lisibles dans n'importe quelle direction : fond, glace et boules s'en servent. */
export const SKY = /* glsl */ `
uniform sampler2D uFar,uNear; uniform vec4 uRing; // rayons puis hauteurs des deux lisières
vec3 skyAt(vec3 d){
  float y=max(d.y,0.); vec3 c=mix(vec3(.027,.051,.108),vec3(.0030,.0074,.030),pow(smoothstep(-.02,.46,y),.72));
  vec2 m=normalize(uMoonL.xz); float a=max(0.,dot(normalize(d.xz+1e-5),m)); return c*(1.+.55*pow(a,3.)*exp(-y*3.2)); }
vec4 ring(sampler2D t,vec3 o,vec3 d,float R,float H,float lod){
  float A=dot(d.xz,d.xz),B=dot(d.xz,o.xz),C=dot(o.xz,o.xz)-R*R; float s=(-B+sqrt(max(B*B-A*C,0.)))/A; vec3 p=o+d*s;
  float v=p.y/H; if(v>1.||v<0.) return vec4(0.); vec4 c=textureLod(t,vec2(atan(p.z,p.x)/6.2831853+.5,v),lod); c.rgb/=max(c.a,1e-3); return vec4(c.rgb*c.rgb,c.a); }
/** Tout ce qu'on voit au loin depuis o dans la direction d. */
vec3 farAway(vec3 o,vec3 d,float lod){
  vec3 c=skyAt(d); vec4 f=ring(uFar,o,d,uRing.x,uRing.z,lod); c=mix(c,f.rgb,f.a); f=ring(uNear,o,d,uRing.y,uRing.w,lod); c=mix(c,f.rgb,f.a);
  float haze=exp(-max(d.y,0.)*26.); return mix(c,vec3(.030,.052,.108),haze*.55); }
`;

/** Fissures, givre et congères : calculés une seule fois dans une image, car très coûteux. */
function bakeIce(r: T.WebGLRenderer, size: number): T.Texture {
  const target = new T.WebGLRenderTarget(size, size, { depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter });
  target.texture.anisotropy = 8;
  const m = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.RawShaderMaterial({
      glslVersion: T.GLSL3,
      depthTest: false,
      depthWrite: false,
      vertexShader: 'in vec3 position; out vec2 u; void main(){ u=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: /* glsl */ `precision highp float; in vec2 u; out vec4 o; ${NOISE}
vec2 h22(vec2 p){ vec3 a=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); a+=dot(a,a.yzx+33.33); return fract((a.xx+a.yz)*a.zy); }
float crack(vec2 x){ vec2 n=floor(x),f=fract(x),mr=vec2(0),mg=vec2(0); float md=8.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j),q=g+h22(n+g)-f; float d=dot(q,q); if(d<md){ md=d; mr=q; mg=g; } }
  md=8.; for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){ vec2 g=mg+vec2(i,j),q=g+h22(n+g)-f; if(dot(mr-q,mr-q)>1e-5) md=min(md,dot(.5*(mr+q),normalize(q-mr))); } return md; }
void main(){ vec2 P=(u-.5)*${ICE.toFixed(1)}; vec2 b=vec2(n2(P*.55),n2(P*.55+17.)),e=vec2(n2(P*6.),n2(P*6.+9.));
  float c1=crack(P*.30+.20*b+.018*e+3.),c2=crack(P*1.05+.16*b+.03*e+9.);
  float r=length(P); float drift=smoothstep(.50,.64,fb(P*vec2(.55,.8)+vec2(4.,1.))+.17*smoothstep(8.,14.,r)-.34*(1.-smoothstep(5.5,9.5,r)));
  vec2 wd=vec2(dot(P,vec2(.8,.6)),dot(P,vec2(-.6,.8))); float frost=clamp(.75*smoothstep(.46,.80,fb(P*1.3+9.))+.75*smoothstep(.52,.74,fb(wd*vec2(.42,2.1)+20.)),0.,1.);
  o=vec4(min(1.,5.*c1),min(1.,5.*c2),drift,frost); }`,
    }),
  );
  m.frustumCulled = false;
  const s = new T.Scene();
  s.add(m);
  r.setRenderTarget(target);
  r.render(s, new T.Camera());
  r.setRenderTarget(null);
  return target.texture;
}

/** Îlot de neige sous le sapin : bosses, crêtes de vent, léger creux autour du tronc. */
function islandGeometry(): T.BufferGeometry {
  const rings = 110;
  const sides = 200;
  const pos: number[] = [];
  const idx: number[] = [];
  const h = (x: number, y: number) => {
    const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
    return s - Math.floor(s);
  };
  const noise = (x: number, y: number) => {
    const i = Math.floor(x);
    const j = Math.floor(y);
    const f = (t: number) => t * t * (3 - 2 * t);
    const u = f(x - i);
    const v = f(y - j);
    return (h(i, j) * (1 - u) + h(i + 1, j) * u) * (1 - v) + (h(i, j + 1) * (1 - u) + h(i + 1, j + 1) * u) * v;
  };
  const fbm = (x: number, y: number) => 0.55 * noise(x, y) + 0.28 * noise(x * 2.1 + 5, y * 2.1) + 0.17 * noise(x * 4.3, y * 4.3 + 8);
  for (let i = 0; i <= rings; i++)
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const r = Math.pow(i / rings, 0.8) * 2.1;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const edge = 1.34 + 0.15 * Math.sin(2 * a + 0.6) + 0.10 * Math.sin(3 * a + 2) + 0.62 * (fbm(Math.cos(a) * 1.9 + 7, Math.sin(a) * 1.9) - 0.5) + 0.16 * (fbm(Math.cos(a) * 7 + 3, Math.sin(a) * 7 + 9) - 0.5);
      const q = 1 - r / edge;
      let y = -0.05;
      if (q > 0) {
        const wind = 0.018 * Math.sin((x * 0.8 + z * 0.6 + 0.25 * fbm(x * 2, z * 2)) * 17) * Math.min(1, q * 5) * fbm(x * 1.5 + 3, z * 1.5);
        y = 0.062 * (1 - Math.exp(-q * 7)) + 0.15 * q + 0.20 * (fbm(x * 1.55 + 2, z * 1.55 + 4) - 0.42) * Math.min(1, q * 2.6) + 0.05 * (fbm(x * 5 + 2, z * 5 + 4) - 0.45) * Math.min(1, q * 5) + wind - 0.035 * Math.exp(-((r / 0.13) ** 2));
        y = Math.max(y, 0.004);
      }
      pos.push(x, y, z);
      if (i && j) {
        const o = i * (sides + 1) + j;
        idx.push(o - 1, o - sides - 2, o, o - sides - 2, o - sides - 1, o);
      }
    }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Brume éclairée par le sapin : le rayon passe plus ou moins près de lui. */
const HALO = /* glsl */ `
vec3 halo(vec3 o,vec3 d){ float t=max(0.,-dot(o.xz,d.xz)/max(dot(d.xz,d.xz),1e-5)); vec3 p=o+d*t; float R=.98*clamp(1.-p.y/2.75,0.,1.); float q=max(0.,length(p.xz)-R*.75)+max(0.,p.y-2.9)+max(0.,-p.y);
  return vec3(1.,.50,.18)*(.060*exp(-q*3.4)+.022*exp(-q*1.05)); }
`;

/** Brume posée sur le lac : elle mange les lointains. */
const MIST = 'vec3 mist(vec3 S,float d){ return mix(S,vec3(.026,.046,.098),smoothstep(6.,17.,d)*.82); }\n';

/** Lueur d'ensemble du sapin sur ce qui l'entoure. */
const POOL = /* glsl */ `
vec3 pool(vec3 P){ float r=length(P.xz); return vec3(1.,.52,.20)*(.050*exp(-r*r*.16)+.115*exp(-r*r*.95)); }
`;

/** Berge : un talus de neige irrégulier tout autour du lac, qui cache le pied de la forêt. */
function shoreGeometry(): T.BufferGeometry {
  const sides = 420;
  const rows = 14;
  const pos: number[] = [];
  const idx: number[] = [];
  const wave = (a: number, k: number, s: number) => Math.sin(a * k + s) * 0.5 + Math.sin(a * (k * 2 + 1) + s * 3.1) * 0.3 + Math.sin(a * (k * 5 + 2) + s * 5.7) * 0.2;
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const start = 12.9 + 1.1 * wave(a, 3, 1.2);
      const r = start + (i / rows) * (17.6 - start);
      const u = Math.min(1, (r - start) / 3.4);
      const y = u * u * (3 - 2 * u) * (0.42 + 0.26 * wave(a, 4, 0.4)) + 0.10 * Math.min(1, u * 5) * (0.6 + 0.5 * wave(a, 11, 2.2 + i * 0.25)) - 0.02;
      pos.push(Math.cos(a) * r, y, Math.sin(a) * r);
      if (i && j) {
        const o = i * (sides + 1) + j;
        idx.push(o - 1, o - sides - 2, o, o - sides - 2, o - sides - 1, o);
      }
    }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export class World {
  readonly group = new T.Group();
  readonly uniforms: Record<string, T.IUniform>;

  constructor(r: T.WebGLRenderer, layers: Layer[], iceSize: number) {
    const [far, near] = layers as [Layer, Layer];
    this.uniforms = {
      uFar: { value: far.texture },
      uNear: { value: near.texture },
      uRing: { value: new T.Vector4(far.radius, near.radius, far.height, near.height) },
      uIce: { value: bakeIce(r, iceSize) },
    };
    const uniforms = this.uniforms;

    // Ciel, étoiles et lisières.
    const back = material({
      uniforms,
      params: { depthTest: false, depthWrite: false },
      vertex: 'in vec3 position; uniform mat4 uIVP; out vec3 vD; void main(){ vIce=1.; vec4 p=uIVP*vec4(position.xy,1.,1.); vD=p.xyz/p.w-uEye; gl_Position=vec4(position.xy,1.,1.); }',
      fragment: /* glsl */ `in vec3 vD; ${NOISE}${LIGHT}${SKY}${HALO}
void main(){ vec3 d=normalize(vD); vec3 c=farAway(uEye,d,0.);
  if(d.y>.05){ vec3 q=d*170.; vec3 i=floor(q); float h=h1(i); if(h>.991){ vec3 f=q-i-.5+.5*(vec3(h1(i+3.),h1(i+7.),h1(i+11.))-.5); float m=(h-.991)/.009; c+=mix(vec3(.55,.70,1.),vec3(1.,.86,.70),h1(i+19.))*smoothstep(.13+.10*m,.0,length(f))*(.06+.80*m*m*m)*smoothstep(.07,.30,d.y); } }
  put(c,halo(uEye,d)*.55); }`,
    });
    this.group.add(mesh(new T.PlaneGeometry(2, 2), back, -5));

    // Glace : ce qu'elle réfléchit d'abord, puis le givre posé dessus.
    const disc = new T.CircleGeometry(15.8, 96);
    disc.rotateX(-Math.PI / 2);
    const plane = 'in vec3 position; out vec3 vP; void main(){ vP=position; gl_Position=place(position); }';
    const under = material({
      uniforms,
      params: { depthWrite: false },
      vertex: plane,
      fragment: /* glsl */ `in vec3 vP; ${NOISE}${LIGHT}${SKY}${HALO}
void main(){ vec3 D=normalize(vP-uEye); float F=.04+.96*pow(1.-clamp(-D.y,0.,1.),5.);
  vec3 R=vec3(D.x,-D.y,D.z); R.y*=1.+uJ2.x*60.; R.xz+=vec2(-R.z,R.x)*uJ2.y*5.;
  vec3 c=vec3(.0016,.0042,.0090)+farAway(vP,normalize(R),1.)*F*.80; put2(c,vec3(0.),halo(vP,normalize(vec3(D.x,-D.y,D.z)))*(.7+1.1*F)); }`,
    });
    this.group.add(mesh(disc, under, -4));
    const frost = material({
      uniforms,
      vertex: plane,
      fragment: /* glsl */ `in vec3 vP; uniform sampler2D uIce; ${NOISE}${LIGHT}${SNOW_LIGHT}${POOL}${MIST}
void main(){ vec4 b=texture(uIce,vP.xz/${ICE.toFixed(1)}+.5); vec3 V=normalize(uEye-vP); float dist=length(uEye-vP),r=length(vP.xz);
  // Les fissures plongent dans l'épaisseur : on les relit un peu plus bas, le long du regard.
  vec2 dive=-V.xz/max(V.y+.35,.2); vec4 b2=texture(uIce,(vP.xz+dive*.016)/${ICE.toFixed(1)}+.5),b3=texture(uIce,(vP.xz+dive*.040)/${ICE.toFixed(1)}+.5);
  float w=.0016+.00085*dist,m1=max(0.,b.r*.667-.0032),m2=max(0.,b.g*.19-.0042); float some=n2(vP.xz*.8+3.); float thin=n2(vP.xz*2.7+40.); float k1=(1.-smoothstep(.1*w,w*(.35+.75*thin),m1))*(.12+.88*smoothstep(.18,.75,some)),k2=(1.-smoothstep(.1*w,w*.7,m2))*smoothstep(.52,.86,some)*(.3+.7*thin);
  float wall=(1.-smoothstep(.002,.022,b2.r*.667))*.30*some+(1.-smoothstep(.004,.034,b3.r*.667))*.14*some;
  float grain=texture(uGrain,vec3(vP.xz*1.7,.3)).a; float fog=b.a*(.10+.16*smoothstep(3.,9.,r))*(.3+1.4*grain);
  float shore=smoothstep(10.8,13.6,r+2.2*n2(vP.xz*.35)); float skirt=smoothstep(.10,.62,(2.25-r)*.62+1.3*(b.b*.4+fb(vP.xz*2.4+31.)-.5)+.35*(grain-.5)); float drift=max(max(b.b*smoothstep(.25,.75,grain+.35*b.b+.2),shore),skirt*.96);
  float cov=clamp(max(drift*.97,max(k1*.52+k2*.20,wall)+fog),0.,.985); if(cov<dither()) discard;
  vec3 S,G; vec3 N=snowBump(vP,vec3(0,1,0),.55); snowLit(vP,N,.85,moonVis(vP+vec3(0,.004,0),uJ2),V,S,G);
  float solid=clamp(drift*1.3,0.,1.); S*=mix(.42,.55,solid); S=mist(S,dist);
  vec3 up=vec3(1.,.50,.17)*(k1+k2*.35+wall*.8+fog*.25)*exp(-r*.62)*1.7;
  put2(S,pool(vP)*(.55+.45*solid),up*(1.-solid)); }`,
    });
    this.group.add(mesh(disc, frost, 1));

    // Îlot, et son double sous la glace.
    const island = islandGeometry();
    const snow = (mirror: boolean) =>
      material({
        mirror,
        uniforms,
        params: { side: T.DoubleSide },
        vertex: 'in vec3 position; in vec3 normal; out vec3 vP; out vec3 vN; void main(){ vP=position; vN=normal; gl_Position=place(position); }',
        fragment: /* glsl */ `in vec3 vP; in vec3 vN; ${NOISE}${LIGHT}${SNOW_LIGHT}${POOL}
void main(){ if(vP.y<.0035+.010*n2(vP.xz*19.)) discard; float r=length(vP.xz); vec3 V=normalize(uEye-vP),N=snowBump(vP,normalize(vN),.8),S,G;
  float sky=mix(.16,.95,smoothstep(.15,1.25,r)); snowLit(vP,N,sky,moonVis(vP+N*.005,uJ2),V,S,G);
  put(S*.86,(G*1.2+pool(vP)*(.65+.35*N.y)*1.5)*(uMir<0.?.45:1.)); }`,
      });
    this.group.add(mesh(island, snow(false), 0), mesh(island, snow(true), 0));

    const bank = material({
      uniforms,
      params: { side: T.DoubleSide },
      vertex: 'in vec3 position; in vec3 normal; out vec3 vP; out vec3 vN; void main(){ vP=position; vN=normal; gl_Position=place(position); }',
      fragment: /* glsl */ `in vec3 vP; in vec3 vN; ${NOISE}${LIGHT}${SNOW_LIGHT}${MIST}
void main(){ vec3 V=normalize(uEye-vP),N=snowBump(vP*vec3(.10,.2,.10),normalize(vN),.34),S,G; snowLit(vP,N,.8,1.,V,S,G); put(mist(S*.55,length(uEye-vP)),vec3(0.)); }`,
    });
    this.group.add(mesh(shoreGeometry(), bank, 0));
  }
}
