import * as T from 'three';
import { get, set } from '../state';

const FIRST = 8; // secondes après l'arrivée : le temps de voir les vœux monter et l'aurore se lever
const EVERY = [24, 46] as const; // puis de temps en temps
const FLIGHT = 1.35; // secondes pour traverser le ciel
const TRAIL = 0.46; // longueur de la traînée, en part du trajet
const LINGER = 0.9; // secondes avant que la dernière lueur s'éteigne

const clamp = (x: number) => Math.max(0, Math.min(1, x));
const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));

/** De l'autre côté, une étoile filante passe au-dessus du sapin de temps en temps. On dit qu'il faut alors faire un vœu. */
export class Meteor {
  private wait = FIRST;
  private flight = -1;
  /** Directions du départ et de l'arrivée : accrochées au ciel, elles tournent avec lui. */
  private from = new T.Vector3();
  private to = new T.Vector3();
  private head = new T.Vector3();
  private tail = new T.Vector3();
  private flat = new T.Camera();
  private ready = false;
  readonly scene = new T.Scene();
  private uniforms = {
    uCam: { value: new T.Matrix4() },
    uHead: { value: new T.Vector3() },
    uTail: { value: new T.Vector3() },
    uGlow: { value: new T.Vector2() },
    uDepth: { value: null as T.Texture | null },
    uSize: { value: new T.Vector2() },
  };

  constructor(private camera: T.PerspectiveCamera) {
    const g = new T.InstancedBufferGeometry();
    g.setAttribute('aQ', new T.Float32BufferAttribute([-1, -1, 1, -1, -1, 1, 1, 1], 2));
    // La vraie, puis son reflet dans la glace.
    g.setAttribute('aWay', new T.InstancedBufferAttribute(new Float32Array([1, -1]), 1));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    g.instanceCount = 2;
    const m = new T.Mesh(
      g,
      new T.RawShaderMaterial({
        glslVersion: T.GLSL3,
        depthTest: false,
        depthWrite: false,
        side: T.DoubleSide,
        transparent: true,
        blending: T.CustomBlending,
        blendSrc: T.OneFactor,
        blendDst: T.OneMinusSrcAlphaFactor,
        uniforms: this.uniforms,
        vertexShader: /* glsl */ `precision highp float; in vec2 aQ; in float aWay; uniform mat4 uCam; uniform vec3 uHead,uTail; uniform vec2 uSize; flat out vec2 vH,vT; flat out float vS,vW;
void main(){ gl_Position=vec4(2.,2.,2.,1.); vec4 h=uCam*vec4(uHead.x,uHead.y*aWay,uHead.z,0.),t=uCam*vec4(uTail.x,uTail.y*aWay,uTail.z,0.); if(h.w<=0.||t.w<=0.) return;
  vH=(h.xy/h.w*.5+.5)*uSize; vT=(t.xy/t.w*.5+.5)*uSize; vS=max(1.,uSize.y*.00135); vW=aWay;
  // Un rectangle couché le long de la traînée : on ne calcule que ce qui peut briller.
  vec2 a=vH-vT; float l=length(a); a=l>1.?a/l:vec2(1.,0.); float R=vS*22.; vec2 p=(vH+vT)*.5+a*aQ.x*(l*.5+R)+vec2(-a.y,a.x)*aQ.y*R; gl_Position=vec4(p/uSize*2.-1.,0.,1.); }`,
        // uGlow : éclat de la tête, puis de la traînée.
        fragmentShader: /* glsl */ `precision highp float; precision highp sampler2D; flat in vec2 vH,vT; flat in float vS,vW; uniform sampler2D uDepth; uniform vec2 uSize,uGlow; out vec4 o;
void main(){ vec2 p=gl_FragCoord.xy; float see=0.; for(int i=0;i<4;i++) see+=.25*step(.99999,textureLod(uDepth,(p+vec2(i&1,i>>1)*1.4-.7)/uSize,0.).r); if(see<=0.) discard;
  vec2 e=p-vH,w=vT-vH; float l=max(1.,dot(w,w)),t=clamp(dot(e,w)/l,0.,1.),d=length(e-w*t)/vS,k=dot(e,e)/(vS*vS);
  float line=pow(1.-t,1.7),thin=mix(1.15,.42,t),trail=line*(exp(-d*d/(thin*thin))+.10*exp(-d*.55))*uGlow.y;
  float edge=max(0.,1.-k/440.),head=(2.6/(1.+k*k*.16)+.34*edge*edge/(1.+k*.05))*uGlow.x;
  vec3 c=trail*mix(vec3(1.,.93,.78),vec3(1.,.62,.26),smoothstep(0.,.75,t))*1.25+head*vec3(1.,.90,.72);
  c*=see*(vW<0.?.30:1.); c=sqrt(c*(2.51*c+.03)/(c*(2.43*c+.59)+.14)); c=max(vec3(0.),c-.012); if(c.r<=0.) discard; o=vec4(c,min(1.,c.r*.85)); }`,
      }),
    );
    m.frustumCulled = false;
    this.scene.add(m);
  }

  /** here : on est de l'autre côté, arrivé. quiet : rien d'autre à regarder que le ciel. */
  update(dt: number, here: boolean, quiet: boolean) {
    if (!here) {
      this.wait = FIRST;
      this.flight = -1;
      return;
    }
    if (this.flight >= 0) {
      this.flight += dt / FLIGHT;
      if (this.flight > 1 + LINGER / FLIGHT) this.flight = -1;
    } else if ((this.wait -= dt) <= 0 && quiet) this.launch();
  }

  /** Elle passe au-dessus de l'étoile du sapin, d'un bord du ciel vers l'autre, en descendant. */
  launch() {
    this.wait = EVERY[0] + Math.random() * (EVERY[1] - EVERY[0]);
    this.flight = 0;
    const way = Math.random() < 0.5 ? -1 : 1;
    const low = Math.random() * 0.1;
    const aim = (out: T.Vector3, x: number, y: number) => out.set(x * way, y, 0.5).unproject(this.camera).sub(this.camera.position).normalize();
    aim(this.from, 0.62 + Math.random() * 0.16, 0.95);
    aim(this.to, -0.66 - Math.random() * 0.14, 0.63 - low);
    set('filante', get('filante') + 1);
  }

  draw(r: T.WebGLRenderer, depth: T.Texture, w: number, h: number) {
    const blank = !this.ready; // premier tracé à blanc
    this.ready = true;
    if (this.flight < 0 && !blank) return;
    const k = Math.max(0, this.flight);
    const gone = clamp(((k - 1) * FLIGHT) / LINGER);
    this.head.copy(this.from).lerp(this.to, Math.min(1, k)).normalize();
    this.tail.copy(this.from).lerp(this.to, clamp(k - TRAIL * (1 - 0.35 * gone))).normalize();
    const u = this.uniforms;
    // Elle s'allume en entrant dans l'air, s'avive, puis se consume.
    const burn = ease(k / 0.16) * (0.75 + 0.6 * Math.exp(-(((k - 0.66) / 0.13) ** 2)));
    u.uGlow.value.set(blank ? 0 : burn * (1 - ease((k - 0.8) / 0.2)), blank ? 0 : burn * (1 - ease((k - 0.86) / 0.14) * 0.45) * (1 - gone) ** 2);
    u.uHead.value.copy(this.head);
    u.uTail.value.copy(this.tail);
    u.uCam.value.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    u.uDepth.value = depth;
    u.uSize.value.set(w, h);
    r.setRenderTarget(null);
    r.render(this.scene, this.flat);
  }
}
