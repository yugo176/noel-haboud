import * as T from 'three';
import { LIGHT, NOISE } from '../render/glsl';
import { FAR, material, mesh } from '../render/shared';
import { SNOW_LIGHT } from '../tree/snow';
import { ground } from './ground';
import type { Breathe, Layer } from './panorama';

const ICE = 29; // taille de l'image de la glace, en mètres
/** Tourne le dessin de la glace : à l'ouverture, une fissure part du reflet et le coin du titre reste sombre. */
const TURN = 'vec2 turned(vec2 p){ return vec2(-.866*p.x-.5*p.y,-.866*p.y+.5*p.x); }\n';

/** Ce qui change d'un monde à l'autre : la couleur des lointains, et le ciel. */
const SKY = /* glsl */ `
const vec3 HAZE=vec3(.030,.052,.108);
/** La nuit de neige, sous la lune. */
vec3 nightAt(vec3 d){ float y=max(d.y,0.); vec3 c=mix(vec3(.027,.051,.108),vec3(.0030,.0074,.030),pow(smoothstep(-.02,.46,y),.72));
  vec2 m=normalize(uMoonL.xz); float a=max(0.,dot(normalize(d.xz+1e-5),m)); c*=1.+.55*a*a*a*exp(-y*3.2);
  return mix(c,HAZE,.55*exp(-y*26.)); }
/** L'autre côté : une nuit sans lune, plus profonde, à peine verte au ras de la forêt. */
const vec3 DEEP=vec3(.0075,.0200,.0285);
vec3 deepAt(vec3 d){ float y=max(d.y,0.); return mix(vec3(.0085,.0230,.0330),vec3(.0012,.0028,.0092),pow(smoothstep(-.02,.52,y),.55)); }
`;

/** Un champ d'étoiles : une par case de la voûte, quand le tirage le veut. */
const STARS = /* glsl */ `
vec3 stars(vec3 d,float cells,float rare,float wide){ vec3 q=d*cells,i=floor(q); float h=h1(i); if(h<rare) return vec3(0.);
  vec3 f=q-i-.5+.5*(vec3(h1(i+3.),h1(i+7.),h1(i+11.))-.5); float m=(h-rare)/(1.-rare);
  return mix(vec3(.55,.70,1.),vec3(1.,.86,.70),h1(i+19.))*smoothstep((.13+.10*m)*wide,.0,length(f))*(.06+.80*m*m*m); }
`;

/** Le ciel entier d'un monde, ou le passage de l'un à l'autre. */
const HEAVEN = /* glsl */ `uniform highp sampler3D uGrain;
/** La Voie lactée : une écharpe penchée, sa poussière sombre au milieu, et bien plus d'étoiles qu'ailleurs. */
vec3 milky(vec3 d){ float b=dot(d,vec3(.69,.643,.33))-.10,n=texture(uGrain,d*.17).a,k=texture(uGrain,d*.43+.3).a,s=texture(uGrain,d*1.1+.6).a; b+=.34*(n-.5);
  float band=exp(-b*b*13.),core=exp(-b*b*46.),rift=smoothstep(.40,.66,k*.62+s*.38+.10*core);
  return (vec3(.0070,.0125,.0230)*band+vec3(.036,.032,.037)*core*(.35+1.3*s))*(1.-.80*rift*core)+stars(d,170.,.976,1.1)*1.5+stars(d,310.,mix(.982,.900,band*(1.-.7*rift)),1.7)*.55; }
vec3 heaven(vec3 d,float w){ vec3 c=vec3(0.);
  if(w<1.){ c=nightAt(d); if(d.y>.05) c+=stars(d,170.,.991,1.)*smoothstep(.07,.30,d.y); c*=1.-w; }
  if(w>0.){ c+=w*deepAt(d); if(d.y>0.) c+=w*milky(d)*smoothstep(.015,.22,d.y); }
  return c; }
`;

/**
 * Toute la surface du lac, calculée une seule fois dans une image, car très coûteuse.
 * Rouge et vert : distance aux grandes et aux petites fissures. Bleu : neige posée. Alpha : givre.
 */
async function bakeIce(r: T.WebGLRenderer, size: number, breathe: Breathe): Promise<T.Texture> {
  const target = new T.WebGLRenderTarget(size, size, { depthBuffer: false, generateMipmaps: true, minFilter: T.LinearMipmapLinearFilter, magFilter: T.LinearFilter });
  target.texture.anisotropy = 8;
  const m = new T.Mesh(
    new T.PlaneGeometry(2, 2),
    new T.RawShaderMaterial({
      glslVersion: T.GLSL3,
      depthTest: false,
      depthWrite: false,
      vertexShader: 'in vec3 position; out vec2 u; void main(){ u=position.xy*.5+.5; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: /* glsl */ `precision highp float; in vec2 u; out vec4 o; ${NOISE}${TURN}
vec2 h22(vec2 p){ vec3 a=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973)); a+=dot(a,a.yzx+33.33); return fract((a.xx+a.yz)*a.zy); }
float crack(vec2 x){ vec2 n=floor(x),f=fract(x),mr=vec2(0),mg=vec2(0); float md=8.;
  for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j),q=g+h22(n+g)-f; float d=dot(q,q); if(d<md){ md=d; mr=q; mg=g; } }
  md=8.; for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){ vec2 g=mg+vec2(i,j),q=g+h22(n+g)-f; if(dot(mr-q,mr-q)>1e-5) md=min(md,dot(.5*(mr+q),normalize(q-mr))); } return md; }
void main(){ vec2 P=turned((u-.5)*${ICE.toFixed(1)}); float r=length(P);
  vec2 b=vec2(n2(P*.55),n2(P*.55+17.)),e=vec2(n2(P*6.),n2(P*6.+9.)); float fine; vec2 W=mat2(.80,.60,-.60,.80)*P+.09*vec2(n2(P*5.3+11.),n2(P*5.3+29.)); fine=.45*n2(W*29.)+.33*n2(mat2(.36,.93,-.93,.36)*W*61.)+.22*n2(W.yx*123.+7.);
  // Distances en mètres.
  float c1=crack(P*.30+.11*b+.005*e+3.)/.30;
  float c2=crack(P*1.05+.10*b+.010*e+9.)/1.05;
  float drift=smoothstep(.50,.64,fb(P*vec2(.55,.8)+vec2(4.,1.))+.17*smoothstep(8.,14.,r)-.42*(1.-smoothstep(8.5,11.5,r)));
  float shore=smoothstep(10.8,13.6,r+2.2*n2(P*.35)),skirt=smoothstep(.10,.62,(2.25-r)*.62+1.3*(drift*.4+fb(P*2.4+31.)-.5)+.35*(fine-.5));
  float snow=max(max(drift*smoothstep(.25,.75,fine+.35*drift+.2),shore),skirt*.96);
  vec2 Q=P+1.5*vec2(n2(P*.42+5.),n2(P*.42+23.)),wd=vec2(dot(Q,vec2(.8,.6)),dot(Q,vec2(-.6,.8))); float frost=clamp(.75*smoothstep(.46,.80,fb(P*1.3+9.))+.75*smoothstep(.52,.74,fb(wd*vec2(.42,2.1)+20.)),0.,1.);
  frost*=(.10+.16*smoothstep(3.,9.,r))*3.6*(.45+1.1*n2(P*3.1+7.))*(.7+.6*fine);
  frost=frost*.60+.32*smoothstep(.16,.78,frost+.42*(fine-.5)); // bords rongés, pas en nuages
  o=vec4(min(1.,c1/.12),min(1.,c2/.12),snow,frost); }`,
    }),
  );
  m.frustumCulled = false;
  const s = new T.Scene();
  s.add(m);
  await r.compileAsync(s, new T.Camera());
  // Par bandes : la puce n'est jamais retenue longtemps.
  const strips = 24;
  target.scissorTest = true;
  for (let i = 0; i < strips; i++) {
    target.scissor.set(0, Math.floor((i * size) / strips), size, Math.ceil(size / strips) + 1);
    target.texture.generateMipmaps = i === strips - 1;
    r.setRenderTarget(target);
    r.render(s, new T.Camera());
    r.setRenderTarget(null);
    await breathe((i + 1) / strips);
  }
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

/** Îlot de neige sous le sapin. */
function islandGeometry(): T.BufferGeometry {
  const rings = 110;
  const sides = 200;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= rings; i++)
    for (let j = 0; j <= sides; j++) {
      const a = (j / sides) * Math.PI * 2;
      const r = Math.pow(i / rings, 0.8) * 2.4;
      const x = Math.cos(a) * r;
      const z = Math.sin(a) * r;
      pos.push(x, ground(x, z), z);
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
  return mix(vec3(1.,.50,.18),vec3(.62,.38,.16),uWorld)*(.060*exp(-q*3.4)+.012*exp(-q*1.05)); }
`;

/** Brume posée sur le lac : elle mange les lointains. */
const MIST = 'vec3 mist(vec3 S,float d){ return mix(S,mix(vec3(.026,.046,.098),vec3(.0062,.0165,.0235),uWorld),smoothstep(6.,17.,d)*.82); }\n';

/** Lueur d'ensemble du sapin sur ce qui l'entoure. */
const POOL = /* glsl */ `
/** Lueur du reflet allumé, qui passe à travers la glace et dore la neige au bord de l'eau. */
vec3 glint(vec3 P){ vec2 f=normalize(uEye.xz); return vec3(1.,.60,.24)*.075*smoothstep(.55,1.5,dot(P.xz,f))*exp(-abs(dot(P.xz,vec2(f.y,-f.x)))*1.7-dot(P.xz,P.xz)*.12)*smoothstep(.16,.0,P.y); }
vec3 pool(vec3 P){ float r=dot(P.xz,P.xz); return vec3(1.,.64,.25)*(.016*exp(-r*.20)+.40*exp(-r*1.55)); }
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
  /** Dessin du lac : fissures, neige et givre. */
  readonly pattern: T.Texture;
  /** L'îlot de neige, puis son reflet. De l'autre côté, il n'y en a plus : le sapin pousse dans la glace. */
  private islet: [T.Mesh, T.Mesh];

  /** Change de côté. open : la glace s'efface, et l'on voit encore l'îlot de l'autre monde. */
  turn(side: number, open: number) {
    this.islet[0].visible = !side;
    this.islet[1].visible = !side || open > 0;
  }

  static async create(r: T.WebGLRenderer, layers: Layer[], iceSize: number, breathe: Breathe) {
    return new World(await bakeIce(r, iceSize, breathe), layers);
  }

  private constructor(pattern: T.Texture, layers: Layer[]) {
    this.pattern = pattern;
    const ice = { uIce: { value: this.pattern } };
    const blend = { transparent: true, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor } as const;
    const both = { side: T.DoubleSide } as const;
    const shape = 'in vec3 position; in vec3 normal; out vec3 vP; out vec3 vN; void main(){ vP=position; vN=normal; gl_Position=place(position); }';

    // Ciel et étoiles, au fond de tout.
    const sky = material({
      params: { depthWrite: false },
      uniforms: { uFar: FAR.uWorld },
      vertex: 'in vec3 position; uniform mat4 uIVP; out vec3 vD; void main(){ vIce=1.; vec4 p=uIVP*vec4(position.xy,1.,1.); vD=p.xyz/p.w-uEye; gl_Position=vec4(position.xy,1.,1.); }',
      fragment: /* glsl */ `in vec3 vD; uniform float uFar; ${NOISE}${LIGHT}${SKY}${STARS}${HEAVEN}${HALO}
void main(){ vec3 d=normalize(vD);
  // Au ras de la glace, ses bords passent trop près de l'œil pour être dessinés : c'est le ciel d'en dessous qu'on y voit.
  if(d.y<0.&&uOpen>0.){ d.y=-d.y; put2(heaven(d,uFar),vec3(0.),halo(uEye,d)*.42); return; }
  put(heaven(d,uWorld),halo(uEye,d)*mix(.55,.42,uWorld)); }`,
    });
    this.back.add(mesh(new T.PlaneGeometry(2, 2), sky, 0));

    const trees = (layer: Layer, mirror: boolean) =>
      material({
        mirror,
        uniforms: { uT: { value: layer.texture }, uLod: { value: mirror ? 1.6 : 0 }, ...(mirror ? FAR : {}) },
        params: { ...both, ...blend, depthWrite: !mirror }, // sa profondeur sert à retrouver l'image précédente en rotation
        vertex: 'in vec3 position; in vec2 uv; out vec2 u; out vec3 vP; void main(){ u=uv; vP=position; vec3 p=position; if(uMir<0.) p.y*=1.+uJ2.x*75.*below(); gl_Position=place(p); }',
        fragment: /* glsl */ `in vec2 u; in vec3 vP; uniform sampler2D uT; uniform float uLod; ${LIGHT}${SKY}
void main(){ vec4 c=texture(uT,u,uLod*below()); if(c.a<.004) discard; vec3 e=c.rgb/c.a; e*=e; vec3 d=vP-uEye; e=mix(e*mix(vec3(1.),vec3(.10,.15,.13),uWorld),mix(HAZE,DEEP,uWorld),.55*exp(-abs(d.y)/length(d)*26.));
  if(uMir<0.) e=mix(e,vec3(.0016,.0042,.0090)+e*vIce*.80,below()); oS=vec4(e*c.a,c.a); oG=vec4(0.);
  // Le bord flou d'une cime laisse passer l'aurore : sa profondeur est celle du ciel.
  gl_FragDepth=uMir>0.&&uSide>.5&&c.a<.45?.999995:gl_FragCoord.z; }`,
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
void main(){ float r=length(vP.xz),thin=smoothstep(-.004,.030,vP.y),a=smoothstep(.1,.9,thin+.5*(.6*n2(vP.xz*17.)+.4*n2(vP.xz*47.)-.5)); if(uMir<0.) a*=uThrough>.5?uOpen:1.-uOpen; if(a<.02||a<dither()) discard; vec3 V=normalize(uEye-vP),N=snowBump(vP,normalize(vN),.8),S,G;
  float sky=mix(.16,.95,smoothstep(.15,1.25,r)); vec3 P=vP+N*.005; vec2 j=uJ2*11.,k=vec2(-j.y,j.x)+.006; float sh=.25*(moonVis(P,j)+moonVis(P,-j)+moonVis(P,k)+moonVis(P,-k)); snowLit(vP,N,sky,sh,V,S,G);
  float up=smoothstep(.03,.14,vP.y); S*=mix(.28,.42,up)*mix(.62,1.,smoothstep(.45,1.35,r)); G=G*1.2*up+pool(vP)*mix(1.,1.2+.5*N.y,up);
  // Sous la glace, c'est la neige du sapin allumé : dorée près du tronc, presque éteinte au bord.
  if(uThrough>.5) put2(S,vec3(0.),G); else if(uMir<0.) put(S*.40,G*vec3(1.,.80,.50)*mix(.34,.0,smoothstep(.40,1.15,r))); else put2(S,G,glint(vP)); }`,
      });
    const bank = (mirror: boolean) => material({
      mirror,
      params: both,
      uniforms: mirror ? FAR : {},
      vertex: shape,
      fragment: /* glsl */ `in vec3 vP; in vec3 vN; ${NOISE}${LIGHT}${SNOW_LIGHT}${MIST}
void main(){ vec3 V=normalize(uEye-vP),N=snowBump(vP*vec3(.10,.2,.10),normalize(vN),.34),S,G; snowLit(vP,N,.8,1.,V,S,G); S=mist(S*.44,length(uEye-vP))*mix(1.,.50,uWorld); oS=vec4(uMir<0.?mix(S,vec3(.0016,.0042,.0090)+S*vIce*.80,below()):S,1.); oG=vec4(0.); }`,
    });
    const shore = shoreGeometry();
    this.islet = [mesh(island, snow(false), -2), mesh(island, snow(true), 4)];
    this.back.add(this.islet[0], mesh(shore, bank(false), -1));
    this.under.add(this.islet[1], mesh(shore, bank(true), 3));

    // La glace elle-même : sombre, elle rend le ciel d'autant mieux qu'on la regarde de biais.
    const disc = new T.CircleGeometry(15.8, 96);
    disc.rotateX(-Math.PI / 2);
    const plane = 'in vec3 position; out vec3 vP; void main(){ vP=position; gl_Position=place(position); }';
    const water = material({
      params: { depthWrite: false },
      uniforms: { uWorld: FAR.uWorld },
      vertex: plane,
      fragment: /* glsl */ `in vec3 vP; ${NOISE}${LIGHT}${SKY}${STARS}${HEAVEN}${HALO}
void main(){ vec3 D=normalize(vP-uEye); vec3 R=vec3(D.x,-D.y,D.z); float F=1.-clamp(R.y,0.,1.); F=.04+.96*F*F*F*F*F; vec3 h=halo(vP,R),c;
  if(uSide>.5) c=vec3(.0010,.0034,.0056)+deepAt(R)*F*.85+stars(R,170.,.982,1.6)*max(F,.22)*.55*smoothstep(.02,.25,R.y);
  else c=(vec3(.0016,.0042,.0090)+nightAt(R)*F*.80)*(1.-min(.45,h.r*9.));
  if(uOpen>0.) c=mix(c,heaven(R,uWorld),uOpen);
  if(uSide>.5) put2(c,h*(.35+.9*F)*(1.-uOpen),vec3(0.)); else put2(c,vec3(0.),h*mix(.8+1.2*F,.42,uOpen)); }`,
    });
    this.under.add(mesh(disc, water, 0));

    // Neige posée sur la glace : opaque, bords rongés.
    const drift = material({
      uniforms: ice,
      vertex: plane,
      fragment: /* glsl */ `in vec3 vP; uniform sampler2D uIce; ${NOISE}${LIGHT}${SNOW_LIGHT}${POOL}${MIST}
void main(){ float a=texture(uIce,vP.xz/${ICE.toFixed(1)}+.5).b; if(uSide>.5) a*=mix(.94,.42,smoothstep(.5,1.9,length(vP.xz))); a*=1.-uOpen; if(a<.02||a<dither()) discard; vec3 V=uEye-vP; float dist=length(V); V/=dist; vec3 S,G;
  snowLit(vP,snowBump(vP,vec3(0,1,0),.55),.85,moonVis(vP+vec3(0,.004,0),uJ2),V,S,G);
  // De l'autre côté, cette neige est sous la glace.
  if(uSide>.5){ float r2=dot(vP.xz,vP.xz),n=.55*n2(vP.xz*3.1)+.30*n2(vP.xz*9.7)+.15*n2(vP.xz*31.); vec4 b=texture(uIce,vP.xz/${ICE.toFixed(1)}+.5); float vein=1.-smoothstep(.0,.16,min(b.r,b.g*1.5));
    float shade=smoothstep(.05,.21,sqrt(r2)+.05*(n-.5)); n=smoothstep(.22,.78,n);
    put2(mist(vec3(.008,.021,.032)*(.5+n),dist)*(.4+.6*shade),vec3(1.,.56,.19)*(.36*exp(-r2*2.0)+.075*exp(-r2*.60))*(.45+.75*n+1.2*vein)*(.10+.90*shade),vec3(0.)); } else put2(mist(S*.34,dist),pool(vP),glint(vP)); }`,
    });
    // Givre et fissures : un voile, le reflet continue de briller à travers.
    const frost = material({
      uniforms: ice,
      params: { ...blend, depthFunc: T.LessDepth },
      vertex: plane,
      fragment: /* glsl */ `in vec3 vP; uniform sampler2D uIce; ${NOISE}${TURN}${LIGHT}${POOL}${MIST}${HALO}
void main(){ vec2 uv=vP.xz/${ICE.toFixed(1)}+.5; vec4 b=texture(uIce,uv); vec3 V=uEye-vP; float dist=length(V); V/=dist;
  // Elles s'effacent par endroits, sans jamais se couper en pointillés.
  float w=max(.0062,.0008+.00085*dist),k=0.; if(min(b.r,b.g)<.35){ float some=n2(turned(vP.xz)*.8+3.); vec2 m=max(vec2(0.),b.rg*.12-.0050); k=(1.-smoothstep(0.,w,m.x))*.44*smoothstep(.06,.55,some)+(1.-smoothstep(0.,w,m.y))*.15*smoothstep(.48,.80,some); }
  // Les fissures plongent dans l'épaisseur : on les relit un peu plus bas, le long du regard.
  vec2 gx=dFdx(uv),gy=dFdy(uv); float deep=0.; if(b.r<.8) deep=1.-smoothstep(.003,.030,textureGrad(uIce,uv-V.xz/max(V.y+.35,.2)*${(0.028 / ICE).toFixed(6)},gx,gy).r*.12);
  float near=min(1.,halo(vP,vec3(-V.x,V.y,-V.z)).r*15.);
  // De près, le givre se résout en fines aiguilles couchées dans deux sens ; devant le reflet, il s'efface.
  float grit=.5; if(dist<8.&&b.a>.01){ vec2 q=vP.xz; float side=smoothstep(.36,.64,n2(q*11.)); grit=.42*mix(n2(vec2(dot(q,vec2(.80,.60))*57.,dot(q,vec2(-.60,.80))*230.)),n2(vec2(dot(q,vec2(.34,-.94))*57.+7.,dot(q,vec2(.94,.34))*230.)),side)+.58*n2(q*96.+3.*n2(q*31.)); }
  float fog=b.a*.30*mix(1.,.50+.95*smoothstep(.20,.86,grit),smoothstep(8.,3.,dist))*smoothstep(.8,2.6,dist)*(1.-.72*near),a=min(.985,max(k,deep*.24)+fog)*(1.-uOpen); if(a<.004) discard;
  float sh=moonVis(vP+vec3(0,.004,0),uJ2); vec3 S=vec3(.80,.85,.92)*(uAmb*.93+uMoonC*.36*sh+uMoonC*vec3(.05,.09,.16)*(.35+.65*sh))*.42;
  // Devant le reflet allumé, fissures et givre prennent sa lumière.
  vec3 up=vec3(1.,.52,.16)*(k*1.35+deep*.16+fog*.45)*near*near*.62*(1.-uOpen); S*=1.-.80*near;
  // De l'autre côté, c'est le pied du sapin qui éclaire les fissures : l'or y court et s'éteint au large.
  if(uSide>.5){ float r2=dot(vP.xz,vP.xz); oS=vec4(mist(S*.55,dist)*a,a); oG=vec4(vec3(1.,.56,.19)*(k*1.9+deep*.30+fog*.55)*(.42*exp(-r2*.30)+.07*exp(-r2*.045))*(1.-uOpen),0.); return; }
  oS=vec4(mist(S,dist)*a,a); oG=vec4(pool(vP)*.55*a+up,dot(up,LUM)); }`,
    });
    this.ice.add(mesh(disc, drift, 0), mesh(disc, frost, 1));
  }
}
