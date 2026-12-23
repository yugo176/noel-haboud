import * as T from 'three';
import { FULL, U } from './shared';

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

/** Quelle lumière chaude est visible : le vrai sapin jusqu'à une hauteur, le reflet entre deux profondeurs. */
const LIT = /* glsl */ `
uniform vec3 uRay0,uRayX,uRayY,uCam; uniform float uFront,uSpark; uniform vec2 uBelow;
float axisHeight(vec2 u){ vec3 d=uRay0+uRayX*u.x+uRayY*u.y; vec2 f=normalize(uCam.xz); return uCam.y-d.y*dot(uCam.xz,f)/min(dot(d.xz,f),-1e-3); }
vec3 lit(vec4 g,vec2 u){ float k=clamp(g.a/max(dot(g.rgb,vec3(.3,.6,.1)),1e-4),0.,1.); float h=axisHeight(u);
  float n=.05*sin(u.x*61.)*sin(h*23.); float up=smoothstep(uFront+.05,uFront-.07,h+n);
  float edge=exp(-pow((h+n-uFront+.05)*11.,2.))*uSpark; float dn=smoothstep(uBelow.x-.06,uBelow.x+.06,-h+n)*smoothstep(uBelow.y+.06,uBelow.y-.06,-h+n);
  return g.rgb*((1.-k)*(up+edge*1.4)+k*dn); }
`;

export interface View {
  vp: T.Matrix4;
  eye: T.Vector3;
}

export class Pipeline {
  private quad = new T.Mesh(new T.PlaneGeometry(2, 2));
  private quadScene = new T.Scene();
  private dummy = new T.Camera();
  private g!: T.WebGLRenderTarget;
  private h!: [T.WebGLRenderTarget, T.WebGLRenderTarget];
  private blooms: T.WebGLRenderTarget[] = [];
  private cur = 0;
  private prevVP = new T.Matrix4();
  private frame = 0;
  /** Nombre d'images accumulées depuis l'arrêt de la caméra. */
  samples = 0;
  outW = 0;
  outH = 0;
  inW = 0;
  inH = 0;

  readonly lit = {
    uRay0: { value: new T.Vector3() },
    uRayX: { value: new T.Vector3() },
    uRayY: { value: new T.Vector3() },
    uCam: { value: new T.Vector3() },
    uFront: { value: 9 },
    uSpark: { value: 0 },
    uBelow: { value: new T.Vector2(-9, 9) },
  };

  private taa = pass(
    /* glsl */ `
layout(location=0) out vec4 oS; layout(location=1) out vec4 oG;
uniform sampler2D a,b,dz,ha,hb; uniform vec2 J; uniform float s,uMove,uMaxW; uniform mat4 uRe;
void main(){
  vec2 p=gl_FragCoord.xy; ivec2 hi=textureSize(a,0)-1; vec2 os=vec2(textureSize(ha,0));
  ivec2 k=clamp(ivec2(floor(p*s-J)),ivec2(0),hi); vec2 d=(vec2(k)+.5+J)/s-p; float w=exp(-2.29*dot(d,d))+2e-3;
  vec3 cS=texelFetch(a,k,0).rgb; vec4 cG=min(texelFetch(b,k,0),vec4(14.));
  if(uMove<.5){ vec4 hS=texelFetch(ha,ivec2(p),0),hG=texelFetch(hb,ivec2(p),0); float W=hS.a,n=W+w; oS=vec4((hS.rgb*W+cS*w)/n,n); oG=(hG*W+cG*w)/n; return; }
  float z=1.; vec3 m1=vec3(0),m2=vec3(0); vec4 g1=vec4(0),g2=vec4(0); 
  for(int i=0;i<5;i++){ ivec2 q=clamp(k+(i==0?ivec2(0):i==1?ivec2(1,0):i==2?ivec2(-1,0):i==3?ivec2(0,1):ivec2(0,-1)),ivec2(0),hi);
    z=min(z,texelFetch(dz,q,0).r); vec3 x=texelFetch(a,q,0).rgb; vec4 y=min(texelFetch(b,q,0),vec4(14.)); m1+=x; m2+=x*x; g1+=y; g2+=y*y; }
  m1/=5.; g1/=5.; vec3 sd=sqrt(max(m2/5.-m1*m1,0.)); vec4 sg=sqrt(max(g2/5.-g1*g1,0.));
  vec4 q=uRe*vec4(p/os*2.-1.,z*2.-1.,1.); vec2 pu=q.xy/q.w*.5+.5; float in_=step(0.,pu.x)*step(pu.x,1.)*step(0.,pu.y)*step(pu.y,1.);
  vec4 hS=texture(ha,pu),hG=texture(hb,pu); float W=min(hS.a,uMaxW)*in_;
  hS.rgb=clamp(hS.rgb,m1-1.35*sd,m1+1.35*sd); hG=clamp(hG,g1-1.35*sg,g1+1.35*sg);
  float n=W+w; oS=vec4((hS.rgb*W+cS*w)/n,n); oG=(hG*W+cG*w)/n;
}`,
    { a: tex(), b: tex(), dz: tex(), ha: tex(), hb: tex(), J: { value: new T.Vector2() }, s: { value: 1 }, uMove: { value: 0 }, uMaxW: { value: 9 }, uRe: { value: new T.Matrix4() } },
  );

  private bright = pass(
    `out vec4 o; uniform sampler2D b; ${LIT}
void main(){ vec2 px=1./vec2(textureSize(b,0)),u=gl_FragCoord.xy*4.*px; vec3 c=vec3(0);
  for(int i=0;i<4;i++){ vec2 q=u+px*(vec2(i&1,i>>1)*2.-1.); c+=max(vec3(0),lit(texture(b,q),q)-.55); } o=vec4(c*.25,1.); }`,
    { b: tex(), ...this.lit },
  );

  private down = pass(
    `out vec4 o; uniform sampler2D a; void main(){ vec2 px=1./vec2(textureSize(a,0)),u=gl_FragCoord.xy*2.*px; vec3 c=texture(a,u).rgb*4.;
  c+=texture(a,u+px*1.5).rgb+texture(a,u+px*vec2(-1.5,1.5)).rgb+texture(a,u+px*vec2(1.5,-1.5)).rgb+texture(a,u-px*1.5).rgb; o=vec4(c/8.,1.); }`,
    { a: tex() },
  );

  readonly composite = pass(
    /* glsl */ `
out vec4 o; uniform sampler2D a,b,q0,q1,q2,q3,q4; uniform float t,E,uGlow; ${LIT}
vec3 aces(vec3 c){ return (c*(2.51*c+.03))/(c*(2.43*c+.59)+.14); }
void main(){
  ivec2 k=ivec2(gl_FragCoord.xy); vec2 u=gl_FragCoord.xy/vec2(textureSize(a,0)); vec3 s=texelFetch(a,k,0).rgb; vec3 g=lit(texelFetch(b,k,0),u);
  // Scintillement discret : chaque petite zone respire à son rythme.
  vec2 c=u*vec2(textureSize(a,0))/26.; float ph=fract(sin(dot(floor(c),vec2(12.99,78.23)))*43758.5); g*=.93+.07*sin(t*1.7+ph*40.);
  vec3 col=s*1.15+g; col+=(texture(q0,u).rgb*.05+texture(q1,u).rgb*.07+texture(q2,u).rgb*.09+texture(q3,u).rgb*.11+texture(q4,u).rgb*.12)*uGlow;
  col*=E; vec2 v=u-.5; col*=1.-.75*dot(v,v); col=pow(clamp(aces(col),0.,1.),vec3(1./2.2));
  float n=fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))); o=vec4(col+(n-.5)/255.,1.);
}`,
    { a: tex(), b: tex(), q0: tex(), q1: tex(), q2: tex(), q3: tex(), q4: tex(), t: { value: 0 }, E: { value: 1.6 }, uGlow: { value: 1 }, ...this.lit },
  );

  constructor(private r: T.WebGLRenderer) {
    this.quad.frustumCulled = false;
    this.quadScene.add(this.quad);
  }

  resize(outW: number, outH: number, scale: number) {
    this.dispose();
    this.outW = outW;
    this.outH = outH;
    this.inW = Math.max(2, Math.round(outW * scale));
    this.inH = Math.max(2, Math.round(outH * scale));
    this.r.setSize(outW, outH, false);
    this.g = new T.WebGLRenderTarget(this.inW, this.inH, {
      ...HF,
      count: 2,
      depthBuffer: true,
      minFilter: T.NearestFilter,
      magFilter: T.NearestFilter,
      depthTexture: new T.DepthTexture(this.inW, this.inH, T.UnsignedIntType),
    });
    const hist = () => new T.WebGLRenderTarget(outW, outH, { ...HF, count: 2 });
    this.h = [hist(), hist()];
    this.blooms = [2, 3, 4, 5, 6].map((k) => new T.WebGLRenderTarget(Math.max(1, outW >> k), Math.max(1, outH >> k), HF));
    this.restart();
  }

  private dispose() {
    if (!this.g) return;
    this.g.depthTexture?.dispose();
    this.g.dispose();
    this.h.forEach((x) => x.dispose());
    this.blooms.forEach((x) => x.dispose());
  }

  private draw(m: T.Material, target: T.WebGLRenderTarget | null) {
    this.quad.material = m;
    this.r.setRenderTarget(target);
    this.r.render(this.quadScene, this.dummy);
  }

  /** Efface l'historique : la prochaine image repart de zéro. */
  restart() {
    this.samples = 0;
    for (const h of this.h) {
      this.r.setRenderTarget(h);
      this.r.setClearColor(0, 0);
      this.r.clear(true, false, false);
    }
  }

  get depth(): T.Texture {
    return this.g.depthTexture!;
  }

  /** Dessine la scène une fois et l'ajoute à l'image accumulée. */
  accumulate(scene: T.Scene, camera: T.PerspectiveCamera, moving: boolean) {
    const n = (this.frame++ % 128) + 1;
    const jx = halton(n, 2) - 0.5;
    const jy = halton(n, 3) - 0.5;
    const clean = new T.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    const shift = new T.Matrix4().makeTranslation((2 * -jx) / this.inW, (2 * -jy) / this.inH, 0);
    U.uVP.value.multiplyMatrices(shift, clean);
    U.uIVP.value.copy(U.uVP.value).invert();
    U.uFrame.value = n % 64;
    U.uJ2.value.set((halton(n, 7) - 0.5) * 0.004, (halton(n, 11) - 0.5) * 0.004);
    U.uJ3.value.set((halton(n, 5) - 0.5) / 50, (halton(n, 7) - 0.5) / 75, (halton(n, 11) - 0.5) / 50);
    U.uPx.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / this.inH;
    this.r.setRenderTarget(this.g);
    this.r.setClearColor(0, 0);
    this.r.clear(true, true, false);
    this.r.render(scene, camera);

    const from = this.h[this.cur]!;
    const to = this.h[1 - this.cur]!;
    const t = this.taa.uniforms;
    t.a!.value = this.g.textures[0];
    t.b!.value = this.g.textures[1];
    t.dz!.value = this.g.depthTexture;
    t.ha!.value = from.textures[0];
    t.hb!.value = from.textures[1];
    t.J!.value.set(jx, jy);
    t.s!.value = this.inW / this.outW;
    t.uMove!.value = moving ? 1 : 0;
    t.uRe!.value.multiplyMatrices(this.prevVP, clean.clone().invert());
    this.draw(this.taa, to);
    this.cur = 1 - this.cur;
    this.prevVP.copy(clean);
    this.samples = moving ? 0 : this.samples + 1;
  }

  /** Halo des lumières : à refaire quand l'image ou l'allumage change. */
  glow() {
    this.bright.uniforms.b!.value = this.h[this.cur]!.textures[1];
    this.draw(this.bright, this.blooms[0]!);
    for (let i = 1; i < this.blooms.length; i++) {
      this.down.uniforms.a!.value = this.blooms[i - 1]!.texture;
      this.draw(this.down, this.blooms[i]!);
    }
  }

  show(time: number, camera: T.PerspectiveCamera) {
    this.rays(camera);
    const c = this.composite.uniforms;
    c.a!.value = this.h[this.cur]!.textures[0];
    c.b!.value = this.h[this.cur]!.textures[1];
    this.blooms.forEach((b, i) => (c[`q${i}`]!.value = b.texture));
    c.t!.value = time;
    this.draw(this.composite, null);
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
