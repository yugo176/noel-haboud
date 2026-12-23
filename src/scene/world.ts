import * as T from 'three';
import { LIGHT, NOISE } from '../render/glsl';
import { material, mesh } from '../render/shared';
import { SNOW_LIGHT } from '../tree/snow';
import type { Layer } from './panorama';

const ICE = 29; // taille de l'image de la glace, en mètres

const SKY = /* glsl */ `
const vec3 HAZE=vec3(.030,.052,.108);
vec3 skyAt(vec3 d){
  float y=max(d.y,0.); vec3 c=mix(vec3(.027,.051,.108),vec3(.0030,.0074,.030),pow(smoothstep(-.02,.46,y),.72));
  vec2 m=normalize(uMoonL.xz); float a=max(0.,dot(normalize(d.xz+1e-5),m)); c*=1.+.55*a*a*a*exp(-y*3.2);
  return mix(c,HAZE,.55*exp(-y*26.)); }
`;

/**
 * Toute la surface du lac, calculée une seule fois dans une image, car très coûteuse.
 * Rouge et vert : distance aux grandes et aux petites fissures. Bleu : neige posée. Alpha : givre.
 */
function bakeIce(r: T.WebGLRenderer, size: number): T.Texture {
  const target = new T.WebGLRenderTarget(size, size, { depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter });
  target.texture.anisotropy = 4;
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
void main(){ vec2 P=(u-.5)*${ICE.toFixed(1)}; float r=length(P);
  vec2 b=vec2(n2(P*.55),n2(P*.55+17.)),e=vec2(n2(P*6.),n2(P*6.+9.)); float some=n2(P*.8+3.),thin=n2(P*2.7+40.),fine=.55*n2(P*31.)+.45*n2(P*67.);
  // Distances en mètres. Là où la fissure doit s'effacer, on l'éloigne : elle s'amincit toute seule.
  float c1=crack(P*.30+.20*b+.018*e+3.)/.30+.011*(1.-smoothstep(.18,.75,some))+.0035*(1.-thin);
  float c2=crack(P*1.05+.16*b+.03*e+9.)/1.05+.013*(1.-smoothstep(.52,.86,some)*(.4+.6*thin));
  float drift=smoothstep(.50,.64,fb(P*vec2(.55,.8)+vec2(4.,1.))+.17*smoothstep(8.,14.,r)-.34*(1.-smoothstep(5.5,9.5,r)));
  float shore=smoothstep(10.8,13.6,r+2.2*n2(P*.35)),skirt=smoothstep(.10,.62,(2.25-r)*.62+1.3*(drift*.4+fb(P*2.4+31.)-.5)+.35*(fine-.5));
  float snow=max(max(drift*smoothstep(.25,.75,fine+.35*drift+.2),shore),skirt*.96);
  vec2 Q=P+1.5*vec2(n2(P*.42+5.),n2(P*.42+23.)),wd=vec2(dot(Q,vec2(.8,.6)),dot(Q,vec2(-.6,.8))); float frost=clamp(.75*smoothstep(.46,.80,fb(P*1.3+9.))+.75*smoothstep(.52,.74,fb(wd*vec2(.42,2.1)+20.)),0.,1.);
  frost*=(.10+.16*smoothstep(3.,9.,r))*3.6*(.45+1.1*n2(P*3.1+7.))*(.7+.6*fine);
  o=vec4(min(1.,c1/.12),min(1.,c2/.12),snow,frost); }`,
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

/** Une lisière : un cylindre autour du lac, tapissé de l'image composée au chargement. */
function ringGeometry(layer: Layer): T.BufferGeometry {
  const sides = 96;
  const rows = 3;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rows; i++)
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides - 0.5) * Math.PI * 2;
      pos.push(Math.cos(a) * layer.radius, (i / rows) * layer.height, Math.sin(a) * layer.radius);
      uv.push(j / sides, i / rows);
      if (i && j) {
        const o = i * (sides + 1) + j;
        idx.push(o - 1, o - sides - 2, o, o - sides - 2, o - sides - 1, o);
      }
    }
  const g = new T.BufferGeometry();
  g.setAttribute('position', new T.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new T.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  return g;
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
      const r = Math.pow(i / rings, 0.8) * 2.4;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      const edge = 1.52 + 0.17 * Math.sin(2 * a + 0.6) + 0.10 * Math.sin(3 * a + 2) + 0.62 * (fbm(Math.cos(a) * 1.9 + 7, Math.sin(a) * 1.9) - 0.5) + 0.16 * (fbm(Math.cos(a) * 7 + 3, Math.sin(a) * 7 + 9) - 0.5);
      const q = 1 - r / edge;
      let y = -0.05;
      const soft = Math.min(1, q * 2.4);
      if (q > 0) {
        const wind = 0.018 * Math.sin((x * 0.8 + z * 0.6 + 0.25 * fbm(x * 2, z * 2)) * 17) * Math.min(1, q * 5) * fbm(x * 1.5 + 3, z * 1.5);
        y = 0.012 * Math.min(1, q * 14) + 0.17 * soft * soft * (3 - 2 * soft) * (0.55 + 0.45 * q) + 0.24 * (fbm(x * 1.55 + 2, z * 1.55 + 4) - 0.42) * soft * soft + 0.05 * (fbm(x * 5 + 2, z * 5 + 4) - 0.45) * soft + wind * soft - 0.035 * Math.exp(-((r / 0.13) ** 2));
        y = Math.max(y, 0.004, 0.075 * Math.min(1, q * 7) - 0.004);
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
/** Lueur du reflet allumé, qui passe à travers la glace et dore la neige au bord de l'eau. */
vec3 glint(vec3 P){ vec2 f=normalize(uEye.xz); return vec3(1.,.60,.24)*.075*smoothstep(.55,1.5,dot(P.xz,f))*exp(-abs(dot(P.xz,vec2(f.y,-f.x)))*1.7-dot(P.xz,P.xz)*.12)*smoothstep(.16,.0,P.y); }
vec3 pool(vec3 P){ float r=dot(P.xz,P.xz); return vec3(1.,.60,.26)*(.050*exp(-r*.16)+.140*exp(-r*.95)); }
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
  /** Ce qui est derrière le sapin : ciel, forêt, berge, îlot. */
  readonly back = new T.Scene();
  /** Ce que la glace réfléchit au loin, puis le givre et la neige posés dessus. */
  readonly under = new T.Scene();
  readonly ice = new T.Scene();

  constructor(r: T.WebGLRenderer, layers: Layer[], iceSize: number) {
    const ice = { uIce: { value: bakeIce(r, iceSize) } };
    const blend = { transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor } as const;
    const both = { side: T.DoubleSide } as const;
    const shape = 'in vec3 position; in vec3 normal; out vec3 vP; out vec3 vN; void main(){ vP=position; vN=normal; gl_Position=place(position); }';

    // Ciel et étoiles, au fond de tout.
    const sky = material({
      params: { depthWrite: false },
      vertex: 'in vec3 position; uniform mat4 uIVP; out vec3 vD; void main(){ vIce=1.; vec4 p=uIVP*vec4(position.xy,1.,1.); vD=p.xyz/p.w-uEye; gl_Position=vec4(position.xy,1.,1.); }',
      fragment: /* glsl */ `in vec3 vD; ${NOISE}${LIGHT}${SKY}${HALO}
void main(){ vec3 d=normalize(vD); vec3 c=skyAt(d);
  if(d.y>.05){ vec3 q=d*170.; vec3 i=floor(q); float h=h1(i); if(h>.991){ vec3 f=q-i-.5+.5*(vec3(h1(i+3.),h1(i+7.),h1(i+11.))-.5); float m=(h-.991)/.009; c+=mix(vec3(.55,.70,1.),vec3(1.,.86,.70),h1(i+19.))*smoothstep(.13+.10*m,.0,length(f))*(.06+.80*m*m*m)*smoothstep(.07,.30,d.y); } }
  put(c,halo(uEye,d)*.55); }`,
    });
    this.back.add(mesh(new T.PlaneGeometry(2, 2), sky, 0));

    const trees = (layer: Layer, mirror: boolean) =>
      material({
        mirror,
        uniforms: { uT: { value: layer.texture }, uLod: { value: mirror ? 1.6 : 0 } },
        params: { ...both, ...blend },
        vertex: 'in vec3 position; in vec2 uv; out vec2 u; out vec3 vP; void main(){ u=uv; vP=position; vec3 p=position; if(uMir<0.) p.y*=1.+uJ2.x*75.; gl_Position=place(p); }',
        fragment: /* glsl */ `in vec2 u; in vec3 vP; uniform sampler2D uT; uniform float uLod;
void main(){ vec4 c=texture(uT,u,uLod); if(c.a<.004) discard; vec3 e=c.rgb/c.a; e*=e; vec3 d=vP-uEye; e=mix(e,vec3(.030,.052,.108),.55*exp(-abs(d.y)/length(d)*26.));
  if(uMir<0.) e=vec3(.0016,.0042,.0090)+e*vIce*.80; oS=vec4(e*c.a,c.a); oG=vec4(0.); }`,
      });
    layers.forEach((layer, i) => {
      const g = ringGeometry(layer);
      this.back.add(mesh(g, trees(layer, false), 1 + i));
      this.under.add(mesh(g, trees(layer, true), 1 + i));
    });

    const island = islandGeometry();
    const snow = (mirror: boolean) =>
      material({
        mirror,
        params: both,
        vertex: shape,
        fragment: /* glsl */ `in vec3 vP; in vec3 vN; ${NOISE}${LIGHT}${SNOW_LIGHT}${POOL}
void main(){ float r=length(vP.xz),thin=smoothstep(-.004,.030,vP.y),a=smoothstep(.1,.9,thin+.5*(.6*n2(vP.xz*17.)+.4*n2(vP.xz*47.)-.5)); if(a<.02||a<dither()) discard; vec3 V=normalize(uEye-vP),N=snowBump(vP,normalize(vN),.8),S,G;
  float sky=mix(.16,.95,smoothstep(.15,1.25,r)); vec3 P=vP+N*.005; vec2 j=uJ2*11.,k=vec2(-j.y,j.x)+.006; float sh=.25*(moonVis(P,j)+moonVis(P,-j)+moonVis(P,k)+moonVis(P,-k)); snowLit(vP,N,sky,sh,V,S,G);
  float up=smoothstep(.03,.14,vP.y); S*=mix(.56,.86,up); G=G*1.2*up+pool(vP)*mix(1.,1.2+.5*N.y,up);
  // Sous la glace, c'est la neige du sapin allumé : dorée près du tronc, presque éteinte au bord.
  if(uMir<0.) put(S*.13,G*vec3(1.,.80,.50)*mix(.62,.16,smoothstep(.5,1.5,r))); else put2(S,G,glint(vP)); }`,
      });
    const bank = material({
      params: both,
      vertex: shape,
      fragment: /* glsl */ `in vec3 vP; in vec3 vN; ${NOISE}${LIGHT}${SNOW_LIGHT}${MIST}
void main(){ vec3 V=normalize(uEye-vP),N=snowBump(vP*vec3(.10,.2,.10),normalize(vN),.34),S,G; snowLit(vP,N,.8,1.,V,S,G); put(mist(S*.55,length(uEye-vP)),vec3(0.)); }`,
    });
    this.back.add(mesh(island, snow(false), -2), mesh(shoreGeometry(), bank, -1));
    this.under.add(mesh(island, snow(true), 4));

    // La glace elle-même : sombre, elle rend le ciel d'autant mieux qu'on la regarde de biais.
    const disc = new T.CircleGeometry(15.8, 96);
    disc.rotateX(-Math.PI / 2);
    const plane = 'in vec3 position; out vec3 vP; void main(){ vP=position; gl_Position=place(position); }';
    const water = material({
      params: { depthWrite: false },
      vertex: plane,
      fragment: /* glsl */ `in vec3 vP; ${LIGHT}${SKY}${HALO}
void main(){ vec3 D=normalize(vP-uEye); vec3 R=vec3(D.x,-D.y,D.z); float F=1.-clamp(R.y,0.,1.); F=.04+.96*F*F*F*F*F;
  vec3 h=halo(vP,R); put2((vec3(.0016,.0042,.0090)+skyAt(R)*F*.80)*(1.-min(.72,h.r*13.)),vec3(0.),h*(.8+1.2*F)); }`,
    });
    this.under.add(mesh(disc, water, 0));

    // Neige posée sur la glace : opaque, bords rongés.
    const drift = material({
      uniforms: ice,
      vertex: plane,
      fragment: /* glsl */ `in vec3 vP; uniform sampler2D uIce; ${NOISE}${LIGHT}${SNOW_LIGHT}${POOL}${MIST}
void main(){ float a=texture(uIce,vP.xz/${ICE.toFixed(1)}+.5).b; if(a<.02||a<dither()) discard; vec3 V=uEye-vP; float dist=length(V); V/=dist; vec3 S,G;
  snowLit(vP,snowBump(vP,vec3(0,1,0),.55),.85,moonVis(vP+vec3(0,.004,0),uJ2),V,S,G); put2(mist(S*.56,dist),pool(vP),glint(vP)); }`,
    });
    // Givre et fissures : un voile, le reflet continue de briller à travers.
    const frost = material({
      uniforms: ice,
      params: { ...blend, depthFunc: T.LessDepth },
      vertex: plane,
      fragment: /* glsl */ `in vec3 vP; uniform sampler2D uIce; ${LIGHT}${POOL}${MIST}${HALO}
void main(){ vec2 uv=vP.xz/${ICE.toFixed(1)}+.5; vec4 b=texture(uIce,uv); vec3 V=uEye-vP; float dist=length(V); V/=dist;
  float w=.0016+.00085*dist,k=(1.-smoothstep(.1*w,w,b.r*.12-.003))*.52+(1.-smoothstep(.1*w,w*.7,b.g*.12-.004))*.20;
  // Les fissures plongent dans l'épaisseur : on les relit un peu plus bas, le long du regard.
  vec2 gx=dFdx(uv),gy=dFdy(uv); float deep=0.; if(b.r<.8) deep=1.-smoothstep(.003,.030,textureGrad(uIce,uv-V.xz/max(V.y+.35,.2)*${(0.028 / ICE).toFixed(6)},gx,gy).r*.12);
  float fog=b.a*.28,a=min(.985,max(k,deep*.24)+fog); if(a<.004) discard;
  float sh=moonVis(vP+vec3(0,.004,0),uJ2); vec3 S=vec3(.80,.85,.92)*(uAmb*.93+uMoonC*.36*sh+uMoonC*vec3(.05,.09,.16)*(.35+.65*sh))*.42;
  // Devant le reflet allumé, fissures et givre prennent sa lumière.
  float near=min(1.,halo(vP,vec3(-V.x,V.y,-V.z)).r*15.); vec3 up=vec3(1.,.52,.16)*(k*1.35+deep*.16+fog*.45)*near*near*.62; S*=1.-.80*near;
  oS=vec4(mist(S,dist)*a,a); oG=vec4(pool(vP)*.55*a+up,dot(up,LUM)); }`,
    });
    this.ice.add(mesh(disc, drift, 0), mesh(disc, frost, 1));
  }
}
