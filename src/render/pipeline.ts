import * as T from 'three';
import { NOISE, SPIRAL } from './glsl';
import { BEND, FAR, FULL, U } from './shared';

const HF = { type: T.HalfFloatType, depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter } as const;
const pass = (fragmentShader: string, uniforms: Record<string, T.IUniform>, vertexShader = FULL) =>
  new T.RawShaderMaterial({
    glslVersion: T.GLSL3,
    vertexShader: 'in vec3 position;' + vertexShader,
    fragmentShader: 'precision highp float; precision highp int; precision highp sampler2D;\n' + fragmentShader,
    uniforms,
    depthTest: false,
    depthWrite: false,
  });
const tex = () => ({ value: null as T.Texture | null });
const SPOTS = 6;

/** Suite de Halton : des décalages bien répartis, sans motif visible. */
export function halton(i: number, b: number): number {
  let f = 1;
  let v = 0;
  while (i > 0) {
    f /= b;
    v += f * (i % b);
    i = Math.floor(i / b);
  }
  return v;
}

/** Éclat du reflet une fois le vrai sapin allumé. */
const CALM = '.62';

/** Du calcul à l'écran : la lumière forte s'arrondit, puis l'image prend la courbe de l'écran. */
const DEVELOP = /* glsl */ `
vec3 aces(vec3 c){ return (c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); }
vec3 develop(vec3 c,vec2 u,float E){ vec2 v=u-.5; return pow(clamp(aces(c*E*(1.-.75*dot(v,v))),0.,1.),vec3(1./2.2)); }
`;

/**
 * Pour ce qu'on dessine par-dessus l'image finie avec la même lumière que le reste : une boule qui vole, par exemple.
 * S : lumière froide ; G : chaude ; U : venue du reflet. À utiliser quand le sapin est allumé.
 */
export const DEVELOPED = /* glsl */ `
uniform sampler2D q0; uniform float E,uGlow; uniform vec2 uNight,uOut; uniform vec3 uTint;
${DEVELOP}
vec3 developed(vec3 S,vec3 G,vec3 U){ vec2 u=gl_FragCoord.xy/uOut; return develop(S*uNight.y+(G+U*${CALM})*uTint+texture(q0,u).rgb*uGlow,u,E); }
`;

/** Quelle lumière chaude est visible : le vrai sapin jusqu'à une hauteur, le reflet entre deux profondeurs. */
const LIT = /* glsl */ `${SPIRAL}
uniform vec3 uRay0,uRayX,uRayY,uCam,uTint; uniform float uFront,uSpark; uniform vec2 uBelow;
/** Point visé, dans le plan du tronc. */
vec3 onAxis(vec2 u){ vec3 d=uRay0+uRayX*u.x+uRayY*u.y; vec2 f=normalize(uCam.xz); return uCam-d*dot(uCam.xz,f)/min(dot(d.xz,f),-1e-3); }
vec3 lit(vec4 g,vec2 u){ float k=clamp(g.a/max(dot(g.rgb,vec3(.3,.6,.1)),1e-4),0.,1.); // part venue du reflet
  // Une fois le vrai sapin allumé, son reflet passe au second plan.
  float calm=mix(1.,${CALM},smoothstep(.5,3.,uFront)); if(uFront>8.&&uBelow.y>8.) return g.rgb*uTint*mix(1.,calm,k); if(uFront>8.&&uBelow.y<0.) return g.rgb*uTint*(1.-k); vec3 A=onAxis(u); float h=A.y,w=twist(A,uCam),m=dot(g.rgb,vec3(.3,.6,.1));
  // Là où la lumière est faible, dans la brume autour du sapin, le front se fond : on ne doit pas voir passer une ligne.
  float soft=mix(.42,.06,smoothstep(.02,.14,m)),n=.05*sin(u.x*61.)*sin(h*23.)-w,up=smoothstep(uFront+soft,uFront-soft,h+n);
  float x=(h+n-uFront+.05)*11.,edge=exp(-x*x)*uSpark*smoothstep(.02,.25,m); float dn=smoothstep(uBelow.x-.06,uBelow.x+.06,-h+n)*smoothstep(uBelow.y+soft,uBelow.y-soft,-h+n);
  // Au-dessus de la glace, la lueur venue d'en dessous faiblit quand le reflet s'éteint.
  dn=mix(dn,clamp(uBelow.y*.7,0.,1.),smoothstep(-.03,.05,h));
  return g.rgb*uTint*((1.-k)*(up+edge*1.4)+k*dn*calm); }
`;

export interface View {
  vp: T.Matrix4;
  eye: T.Vector3;
}

export class Pipeline {
  private quad = new T.Mesh(new T.PlaneGeometry(2, 2));
  private quadScene = new T.Scene();
  private dummy = new T.Camera();
  /** À l'arrêt, puis en mouvement (plus petits) : image du moment et historique. */
  private g: T.WebGLRenderTarget[] = [];
  private h: T.WebGLRenderTarget[][] = [];
  private blooms: T.WebGLRenderTarget[] = [];
  private now!: T.WebGLRenderTarget;
  private last!: T.WebGLRenderTarget;
  private slice = 0;
  private jitter = new T.Vector2();
  private clean = new T.Matrix4();
  private prevVP = new T.Matrix4();
  private frame = 0;
  private phone = matchMedia('(pointer: coarse)').matches;
  /** Nombre d'images accumulées depuis l'arrêt de la caméra. */
  samples = 0;
  outW = 0;
  outH = 0;

  readonly lit = {
    uRay0: { value: new T.Vector3() },
    uRayX: { value: new T.Vector3() },
    uRayY: { value: new T.Vector3() },
    uCam: { value: new T.Vector3() },
    uFront: { value: 9 },
    uSpark: { value: 0 },
    uBelow: { value: new T.Vector2(-9, 9) },
    /** Couleur des ampoules, comparée au blanc chaud d'origine. */
    uTint: { value: new T.Vector3(1, 1, 1) },
  };

  /** Endroits de l'image qui viennent de changer alors que rien d'autre ne bouge : on y oublie l'ancienne image. */
  private spots: { x: number; y: number; r: number; keep: number; left: number }[] = [];

  private taa = pass(
    /* glsl */ `
layout(location=0) out vec4 oS; layout(location=1) out vec4 oG;
uniform sampler2D a,b,dz,ha,hb; uniform vec2 J,uOut,s; uniform vec3 uPlane; uniform vec4 uSpot[${SPOTS}]; uniform float uMove,uMaxW; uniform mat4 uRe;
void main(){
  vec2 p=gl_FragCoord.xy; ivec2 hi=textureSize(a,0)-1;
  ivec2 k=clamp(ivec2(floor(p*s-J)),ivec2(0),hi); vec2 d=(vec2(k)+.5+J)/s-p; float w=exp(-2.29*dot(d,d))+2e-3;
  vec3 cS=clamp(texelFetch(a,k,0).rgb,0.,64.); vec4 cG=clamp(texelFetch(b,k,0),0.,14.);
  if(uMove<.5){ vec4 hS=texture(ha,p/uOut),hG=texture(hb,p/uOut); float W=min(hS.a,uMaxW); for(int i=0;i<${SPOTS};i++) if(distance(p,uSpot[i].xy)<uSpot[i].z) W=min(W,uSpot[i].w);
    float n=W+w; oS=vec4((hS.rgb*W+cS*w)/n,n); oG=(hG*W+cG*w)/n; return; }
  float z=1.; vec3 m1=vec3(0),m2=vec3(0); vec4 g1=vec4(0),g2=vec4(0); 
  for(int i=0;i<5;i++){ ivec2 q=clamp(k+(i==0?ivec2(0):i==1?ivec2(1,0):i==2?ivec2(-1,0):i==3?ivec2(0,1):ivec2(0,-1)),ivec2(0),hi);
    z=min(z,texelFetch(dz,q,0).r); vec3 x=texelFetch(a,q,0).rgb; vec4 y=min(texelFetch(b,q,0),vec4(14.)); m1+=x; m2+=x*x; g1+=y; g2+=y*y; }
  // La glace n'écrit pas de profondeur : on retrouve la sienne, qui est un plan.
  if(z>.99999) z=clamp(dot(uPlane,vec3(p/uOut*2.-1.,1.))*.5+.5,0.,1.);
  m1/=5.; g1/=5.; vec3 sd=sqrt(max(m2/5.-m1*m1,0.)); vec4 sg=sqrt(max(g2/5.-g1*g1,0.));
  vec4 q=uRe*vec4(p/uOut*2.-1.,z*2.-1.,1.); vec2 pu=q.xy/q.w*.5+.5; float in_=step(0.,pu.x)*step(pu.x,1.)*step(0.,pu.y)*step(pu.y,1.);
  vec4 hS=texture(ha,pu),hG=texture(hb,pu); float W=min(hS.a,uMaxW)*in_;
  hS.rgb=clamp(hS.rgb,m1-1.35*sd,m1+1.35*sd); hG=clamp(hG,g1-1.35*sg,g1+1.35*sg);
  float n=W+w; oS=vec4((hS.rgb*W+cS*w)/n,n); oG=(hG*W+cG*w)/n;
}`,
    { a: tex(), b: tex(), dz: tex(), ha: tex(), hb: tex(), J: { value: new T.Vector2() }, uOut: { value: new T.Vector2() }, uPlane: { value: new T.Vector3() }, s: { value: new T.Vector2() }, uMove: { value: 0 }, uMaxW: { value: 9 }, uSpot: { value: Array.from({ length: SPOTS }, () => new T.Vector4()) }, uRe: { value: new T.Matrix4() } },
  );

  private bright = pass(
    `out vec4 o; uniform sampler2D b; uniform vec2 uPix; ${LIT}
void main(){ vec2 px=uPix*.25,u=gl_FragCoord.xy*uPix; vec3 c=vec3(0);
  for(int i=0;i<4;i++){ vec2 q=u+px*(vec2(i&1,i>>1)*2.-1.); c+=max(vec3(0),lit(texture(b,q),q)-.55); } o=vec4(c*.25,1.); }`,
    { b: tex(), uPix: { value: new T.Vector2() }, ...this.lit },
  );

  private down = pass(
    `out vec4 o; uniform sampler2D a; uniform vec2 uPix; void main(){ vec2 px=1./vec2(textureSize(a,0)),u=gl_FragCoord.xy*uPix; vec3 c=texture(a,u).rgb*4.;
  c+=texture(a,u+px*1.5).rgb+texture(a,u+px*vec2(-1.5,1.5)).rgb+texture(a,u+px*vec2(1.5,-1.5)).rgb+texture(a,u-px*1.5).rgb; o=vec4(c/8.,1.); }`,
    { a: tex(), uPix: { value: new T.Vector2() } },
  );

  /** Reporte l'ancienne image dans une nouvelle taille : elle compte pour quatre passes, puis s'efface sous les suivantes. */
  private carry = pass(
    'layout(location=0) out vec4 oS; layout(location=1) out vec4 oG; uniform sampler2D a,b; uniform vec2 uOut; void main(){ vec2 u=gl_FragCoord.xy/uOut; oS=vec4(texture(a,u).rgb,4.); oG=texture(b,u); }',
    { a: tex(), b: tex(), uOut: { value: new T.Vector2() } },
  );

  /** Le monde se retourne : la lumière venue d'en dessous vient maintenant d'en haut, et l'inverse. */
  private over = pass(
    'layout(location=0) out vec4 oS; layout(location=1) out vec4 oG; uniform sampler2D a,b; void main(){ ivec2 p=ivec2(gl_FragCoord.xy); oS=texelFetch(a,p,0); oG=texelFetch(b,p,0); oG.a=max(0.,dot(oG.rgb,vec3(.3,.6,.1))-oG.a); }',
    { a: tex(), b: tex() },
  );

  /** Remonte le halo d'un étage, en l'ajoutant à celui du dessus. */
  private rise = (() => {
    const m = pass('out vec4 o; uniform sampler2D a; uniform vec2 uPix; uniform float k; void main(){ vec2 u=gl_FragCoord.xy*uPix,p=.75/vec2(textureSize(a,0)); o=vec4((texture(a,u+p).rgb+texture(a,u-p).rgb+texture(a,u+vec2(p.x,-p.y)).rgb+texture(a,u+vec2(-p.x,p.y)).rgb)*.25*k,1.); }', { a: tex(), uPix: { value: new T.Vector2() }, k: { value: 1 } });
    Object.assign(m, { transparent: true, blending: T.CustomBlending, blendEquation: T.AddEquation, blendSrc: T.OneFactor, blendDst: T.ConstantAlphaFactor });
    return m;
  })();

  readonly composite = pass(
    /* glsl */ `
out vec4 o; uniform sampler2D a,b,q0,dz,uSky; uniform float t,E,uGlow,uStill,uMist,uSide,uOpen,uFar,uAurora; uniform vec2 uNight; uniform vec2 uOut; ${NOISE}${LIT}${BEND}
/** Brume au ras du lac, entre le sapin et la forêt : elle glisse lentement, même quand rien d'autre ne bouge. */
vec3 mist(vec2 u){ vec3 d=uRay0+uRayX*u.x+uRayY*u.y; float A=dot(d.xz,d.xz),B=dot(uCam.xz,d.xz),C=dot(uCam.xz,uCam.xz); vec3 P=uCam+d*(sqrt(max(0.,B*B-A*(C-150.)))-B)/A;
  if(P.y<-1.5||P.y>2.4) return vec3(0.); float z=6./(120.-119.95*textureLod(dz,u,0.).r),free=smoothstep(1.1,2.4,z-sqrt(C)); if(free<=0.) return vec3(0.);
  vec2 q=P.xz*.34+vec2(t*.034,P.y*.55-t*.011); float n=.62*n2(q)+.38*n2(q*2.7+vec2(-t*.05,3.)); float h=exp(-P.y*P.y*(P.y<0.?mix(4.,.75,uOpen):.75));
  return mix(vec3(.40,.66,1.20),vec3(.06,.17,.24),P.y<0.?uFar:uSide)*uMist*smoothstep(.34,.82,n)*h*free; }
${DEVELOP}
/** L'aurore, partout où rien ne la cache. Quatre mesures, pour que les aiguilles passent devant sans crénelage. */
vec3 aurora(vec2 u){ vec3 c=texture(uSky,u).rgb; if(c.g<.0008) return vec3(0.); float free=0.; for(int i=0;i<4;i++) free+=step(.99999,textureLod(dz,u+(vec2(i&1,i>>1)*1.4-.7)/vec2(textureSize(dz,0)),0.).r); return c*free*.25*uAurora; }
void main(){
  vec2 u=gl_FragCoord.xy/uOut; if(uBends>0) u.y-=bend(u,uOut.x/uOut.y); vec3 s=texture(a,u).rgb+mist(u); if(uAurora>0.) s+=aurora(u); vec3 g=lit(texture(b,u),u);
  // La nuit reste en retrait : la vraie lumière est sous la glace, puis dans le sapin.
  vec3 col=s*mix(uNight.x,uNight.y,smoothstep(.3,2.9,uFront))+g; col+=texture(q0,u).rgb*uGlow;
  // Au repos, quelques cristaux de neige s'allument et s'éteignent.
  if(uStill>.01&&s.b>.2){ vec2 c=gl_FragCoord.xy/max(2.,uOut.y/380.); float h=fract(sin(dot(floor(c),vec2(127.1,311.7)))*43758.5453);
    if(h>.994){ vec2 f=fract(c)*2.-1.; float k=fract(h*917.3); col+=vec3(.80,.92,1.2)*smoothstep(.2,.55,s.b)*pow(max(0.,sin(t*(.5+k)+k*97.)),26.)*max(0.,1.-dot(f,f))*uStill*1.5; } }
  col=develop(col,u,E);
  float n=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); o=vec4(col+(n-.5)/255.,1.);
}`,
    { a: tex(), b: tex(), q0: tex(), dz: tex(), uSky: tex(), uAurora: { value: 0 }, t: { value: 0 }, E: { value: 1.6 }, uGlow: { value: 1 }, uStill: { value: 0 }, uMist: { value: 0.05 }, uSide: U.uSide, uOpen: U.uOpen, uFar: FAR.uWorld, uNight: { value: new T.Vector2(0.78, 0.76) }, uOut: { value: new T.Vector2() }, uBend: U.uBend, uBends: U.uBends, ...this.lit },
  );

  constructor(private r: T.WebGLRenderer) {
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  /** Tous ses programmes, à faire préparer par la puce avant la première image. */
  get programs(): T.Scene {
    const { taa, bright, down, carry, over, rise, composite } = this;
    const s = new T.Scene();
    for (const m of [taa, bright, down, carry, over, rise, composite]) s.add(new T.Mesh(this.quad.geometry, m));
    return s;
  }

  /** inner et outer : part de la définition gardée pendant un mouvement, pour le dessin puis pour l'historique. */
  resize(outW: number, outH: number, inner: number, outer: number) {
    const old = { g: this.g, h: this.h, blooms: this.blooms, now: this.now };
    const same = this.outH > 0 && Math.abs(this.outW / this.outH / (outW / outH) - 1) < 0.01;
    this.outW = outW;
    this.outH = outH;
    this.r.setSize(outW, outH, false);
    const at = (k: number) => [Math.max(2, Math.round(outW * k)), Math.max(2, Math.round(outH * k))] as const;
    const scene = ([w, h]: readonly [number, number]) =>
      new T.WebGLRenderTarget(w, h, {
        ...HF,
        count: 2,
        depthBuffer: true,
        minFilter: T.NearestFilter,
        magFilter: T.NearestFilter,
        depthTexture: new T.DepthTexture(w, h, T.UnsignedIntType),
      });
    const pair = ([w, h]: readonly [number, number]) => [0, 1].map(() => new T.WebGLRenderTarget(w, h, { ...HF, count: 2 }));
    // À pleine définition, le mouvement et l'arrêt partagent les mêmes images : deux fois moins de mémoire.
    const [a, p, one] = [scene(at(1)), pair(at(1)), inner === 1 && outer === 1];
    this.g = [a, one ? a : scene(at(inner))];
    this.h = [p, one ? p : pair(at(outer))];
    this.blooms = [2, 3, 4, 5, 6].map((k) => new T.WebGLRenderTarget(Math.max(1, outW >> k), Math.max(1, outH >> k), HF));
    this.composite.uniforms.uOut!.value.set(outW, outH);
    this.bright.uniforms.uPix!.value.set(1 / this.blooms[0]!.width, 1 / this.blooms[0]!.height);
    this.restart();
    if (same) {
      const c = this.carry.uniforms;
      c.a!.value = old.now.textures[0];
      c.b!.value = old.now.textures[1];
      c.uOut!.value.set(this.now.width, this.now.height);
      this.draw(this.carry, this.now);
      this.samples = 4;
    }
    for (const g of old.g) {
      g.depthTexture?.dispose();
      g.dispose();
    }
    [...old.h.flat(), ...old.blooms].forEach((x) => x.dispose());
  }

  /** Dessine à côté, pour mesurer, sans toucher à l'image en cours. */
  aside(run: () => void) {
    const { now, last, samples } = this;
    const vp = this.prevVP.clone();
    run();
    Object.assign(this, { now, last, samples, slice: 0 });
    this.prevVP.copy(vp);
  }

  private draw(m: T.Material, target: T.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.r.setRenderTarget(target);
    // Un téléphone relit l'ancienne image avant de la recouvrir : on lui dit de l'oublier.
    if (this.phone && target && m !== this.rise) this.r.clear(true, false, false);
    this.r.render(this.quadScene, this.dummy);
  }

  /** Efface l'historique : la prochaine image repart de zéro. */
  restart() {
    this.samples = 0;
    this.slice = 0;
    this.last = this.g[0]!;
    this.now = this.h[0]![0]!;
    this.r.setClearColor(0, 0);
    this.r.setRenderTarget(this.last);
    this.r.clear(true, true, false);
    this.r.setRenderTarget(this.now);
    this.r.clear(true, false, false);
  }

  /** De quoi dessiner à blanc, comme en mouvement. */
  get probe(): T.WebGLRenderTarget {
    return this.g[1]!;
  }

  get depth(): T.Texture {
    return this.last.depthTexture!;
  }

  /** Vrai entre deux tranches d'une même passe. */
  get busy() {
    return this.slice > 0;
  }

  /** Prépare une passe : décalage d'une fraction de pixel et flous tirés au sort. */
  private begin(camera: T.PerspectiveCamera, moving: boolean) {
    const g = this.g[moving ? 1 : 0]!;
    const n = (this.frame++ % 128) + 1;
    this.jitter.set(halton(n, 2) - 0.5, halton(n, 3) - 0.5);
    this.clean.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    U.uVP.value.makeTranslation((2 * -this.jitter.x) / g.width, (2 * -this.jitter.y) / g.height, 0).multiply(this.clean);
    U.uIVP.value.copy(U.uVP.value).invert();
    U.uFrame.value = n % 64;
    U.uJ2.value.set((halton(n, 7) - 0.5) * 0.004, (halton(n, 11) - 0.5) * 0.004);
    U.uJ3.value.set((halton(n, 5) - 0.5) / 50, (halton(n, 7) - 0.5) / 75, (halton(n, 11) - 0.5) / 50);
    U.uPx.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / g.height;
    this.last = g;
    this.r.setRenderTarget(g);
    this.r.setClearColor(0, 0);
    this.r.clear(true, true, false);
  }

  private part(scenes: T.Scene[], camera: T.Camera) {
    this.r.setRenderTarget(this.last);
    for (const s of scenes) this.r.render(s, camera);
  }

  /** Ajoute la passe terminée à l'image accumulée. */
  private resolve(moving: boolean) {
    const pair = this.h[moving ? 1 : 0]!;
    const to = pair[0] === this.now ? pair[1]! : pair[0]!;
    const t = this.taa.uniforms;
    t.a!.value = this.last.textures[0];
    t.b!.value = this.last.textures[1];
    t.dz!.value = this.last.depthTexture;
    t.ha!.value = this.now.textures[0];
    t.hb!.value = this.now.textures[1];
    t.J!.value.copy(this.jitter);
    t.uOut!.value.set(to.width, to.height);
    t.s!.value.set(this.last.width / to.width, this.last.height / to.height);
    t.uMove!.value = moving ? 1 : 0;
    // Juste après un mouvement, l'ancienne image compte peu : le détail revient vite.
    t.uMaxW!.value = moving ? 9 : this.samples === 0 ? 1.5 : 1e6;
    if (moving) this.spots.length = 0;
    (t.uSpot!.value as T.Vector4[]).forEach((v, i) => {
      const s = this.spots[i];
      v.set(s?.x ?? 0, s?.y ?? 0, s?.r ?? 0, s?.keep ?? 0);
    });
    this.spots = this.spots.filter((s) => --s.left > 0);
    const back = this.clean.clone().invert();
    t.uRe!.value.multiplyMatrices(this.prevVP, back);
    const k = new T.Vector4(0, 1, 0, 0).applyMatrix4(back.transpose());
    // Au ras de la glace, son plan n'est plus qu'une ligne : la profondeur du lointain suffit.
    if (Math.abs(k.z) > 1e-6) t.uPlane!.value.set(-k.x / k.z, -k.y / k.z, -k.w / k.z);
    else t.uPlane!.value.set(0, 0, 1);
    this.draw(this.taa, to);
    this.now = to;
    this.prevVP.copy(this.clean);
    this.samples = moving ? 0 : this.samples + 1;
  }

  /** Dessine la scène une fois, d'un coup. */
  accumulate(parts: T.Scene[][], camera: T.PerspectiveCamera, moving: boolean) {
    this.slice = 0;
    this.begin(camera, moving);
    for (const p of parts) this.part(p, camera);
    this.resolve(moving);
  }

  /** Dessine une tranche de la passe en cours. Renvoie vrai quand la passe vient de s'ajouter à l'image. */
  advance(parts: T.Scene[][], camera: T.PerspectiveCamera): boolean {
    if (this.slice === 0) this.begin(camera, false);
    if (this.slice < parts.length) {
      this.part(parts[this.slice++]!, camera);
      return false;
    }
    this.slice = 0;
    this.resolve(false);
    return true;
  }

  /**
   * Quelque chose a changé autour d'un point du monde, sans que la caméra bouge : seul cet endroit se redessine.
   * keep : poids gardé à l'ancienne image pendant quelques passes. 1, elle disparaît vite ; 5, elle fond doucement.
   */
  refresh(at: T.Vector3, radius: number, keep: number, passes: number) {
    const c = new T.Vector4(at.x, at.y, at.z, 1).applyMatrix4(this.clean);
    if (c.w <= 0) return;
    this.spots.push({ x: (c.x / c.w / 2 + 0.5) * this.now.width, y: (c.y / c.w / 2 + 0.5) * this.now.height, r: (radius / (U.uPx.value * c.w)) * (this.now.height / this.last.height) + 3, keep, left: passes });
    this.spots.splice(0, this.spots.length - SPOTS);
    this.samples = Math.min(this.samples, 16);
    this.slice = 0; // la passe commencée montre encore l'ancienne scène
  }

  /** Toute la scène a changé de couleur : l'ancienne image fond sous la nouvelle. */
  renew() {
    this.spots = [{ x: 0, y: 0, r: 1e5, keep: 3, left: 11 }];
    this.samples = Math.min(this.samples, 8);
    this.slice = 0;
  }

  /** On passe de l'autre côté de la glace : l'image accumulée reste juste, à condition de relire ses coordonnées à l'envers. */
  turnOver() {
    const pair = this.h[1]!.includes(this.now) ? this.h[1]! : this.h[0]!;
    const to = pair[0] === this.now ? pair[1]! : pair[0]!;
    this.over.uniforms.a!.value = this.now.textures[0];
    this.over.uniforms.b!.value = this.now.textures[1];
    this.draw(this.over, to);
    this.now = to;
    this.slice = 0;
    this.prevVP.multiply(new T.Matrix4().makeScale(1, -1, 1));
  }

  /** Abandonne une passe commencée : la caméra vient de bouger. */
  cancel() {
    this.slice = 0;
  }

  /** Halo des lumières : à refaire quand l'image ou l'allumage change. */
  glow(camera: T.PerspectiveCamera) {
    this.rays(camera);
    this.bright.uniforms.b!.value = this.now.textures[1];
    this.draw(this.bright, this.blooms[0]!);
    for (let i = 1; i < this.blooms.length; i++) {
      this.down.uniforms.a!.value = this.blooms[i - 1]!.texture;
      this.down.uniforms.uPix!.value.set(1 / this.blooms[i]!.width, 1 / this.blooms[i]!.height);
      this.draw(this.down, this.blooms[i]!);
    }
    // Poids de chaque étage dans l'image finale, du plus fin au plus large.
    const w = [0.05, 0.07, 0.09, 0.11, 0.12];
    for (let i = this.blooms.length - 1; i > 0; i--) {
      this.rise.uniforms.a!.value = this.blooms[i]!.texture;
      this.rise.uniforms.k!.value = i === this.blooms.length - 1 ? w[i]! : 1;
      this.rise.uniforms.uPix!.value.set(1 / this.blooms[i - 1]!.width, 1 / this.blooms[i - 1]!.height);
      this.rise.blendAlpha = w[i - 1]!;
      this.draw(this.rise, this.blooms[i - 1]!);
    }
  }

  show(time: number, camera: T.PerspectiveCamera) {
    this.rays(camera);
    const c = this.composite.uniforms;
    c.a!.value = this.now.textures[0];
    c.b!.value = this.now.textures[1];
    c.q0!.value = this.blooms[0]!.texture;
    c.dz!.value = this.depth;
    c.t!.value = time;
    this.draw(this.composite, null);
  }

  /** Rayons de l'image, pour ce qui se dessine avant elle. */
  aim(camera: T.PerspectiveCamera) {
    this.rays(camera);
  }

  private rays(camera: T.PerspectiveCamera) {
    const inv = camera.projectionMatrixInverse;
    // Rayons dans le plan image : on interpole les directions non normalisées.
    const dir = (x: number, y: number) => {
      const v = new T.Vector3(x, y, 0.5).applyMatrix4(inv);
      v.divideScalar(-v.z);
      return v.applyMatrix3(new T.Matrix3().setFromMatrix4(camera.matrixWorld));
    };
    const o = dir(-1, -1);
    this.lit.uRay0.value.copy(o);
    this.lit.uRayX.value.copy(dir(1, -1)).sub(o);
    this.lit.uRayY.value.copy(dir(-1, 1)).sub(o);
    this.lit.uCam.value.copy(camera.position);
  }
}
