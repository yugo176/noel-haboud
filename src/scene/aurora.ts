import * as T from 'three';
import { NOISE } from '../render/glsl';
import { FULL, U } from '../render/shared';

const RISE = 5; // secondes pour se lever, une fois arrivé de l'autre côté
const SMALL = 90_000; // pixels calculés : elle est douce, l'écran l'agrandit sans que cela se voie

/** L'aurore de l'autre côté : trois rideaux, qui glissent lentement. Calculée en petit, à chaque image, puis posée derrière le sapin par l'image finale. */
export class Aurora {
  private strength = 0;
  private clock = 40;
  private target = new T.WebGLRenderTarget(2, 2, { type: T.HalfFloatType, depthBuffer: false, minFilter: T.LinearFilter, magFilter: T.LinearFilter });
  private scene = new T.Scene();
  private none = new T.Camera();
  private skip = 0;
  private material: T.RawShaderMaterial;

  constructor(rays: Record<'uRay0' | 'uRayX' | 'uRayY' | 'uCam', T.IUniform>) {
    this.material = new T.RawShaderMaterial({
      glslVersion: T.GLSL3,
      depthTest: false,
      depthWrite: false,
      uniforms: { ...rays, uPix: { value: new T.Vector2() }, uT: { value: 0 }, uTurn: { value: new T.Vector2(0, 1) } },
      vertexShader: 'in vec3 position;' + FULL,
      fragmentShader: /* glsl */ `precision highp float; out vec4 o; uniform vec3 uRay0,uRayX,uRayY,uCam; uniform vec2 uPix,uTurn; uniform float uT; ${NOISE}
/** Un rideau : foot, la hauteur de son pied ; tall, celle de ses rayons ; seed, son tirage. Il se plisse, et brille là où il se replie sur lui-même. */
vec3 curtain(vec3 d,float az,float el,float foot,float swing,float tall,float seed){ float t=uT;
  float q=az*7.+2.1*sin(az*3.+seed+t*.050)+seed*2.+t*.045,e=foot+swing*sin(az*2.+seed*1.7+t*.021)+.036*sin(q)+.006*sin(az*31.+seed*5.+t*.21);
  float y=el-e; if(y<-.16||y>tall*3.2) return vec3(0.); float fold=1./(.42+abs(cos(q)))-.42;
  // Les rayons montent vers un même point du ciel : ils s'écartent à peine.
  vec2 c=normalize(d.xz)*(1.+seed); float r=.55*n2(c*17.+vec2(t*.050,seed*9.))+.30*n2(c*47.+vec2(-t*.085,seed*5.))+.15*n2(c*120.+vec2(t*.12,seed)); r=smoothstep(.22,.80,r);
  float some=smoothstep(.26,.66,n2(c*2.3+vec2(t*.018,seed*3.))); some=mix(some,1.,.8*exp(-az*az*4.)*step(seed,.5)); float h=max(y,0.)/(tall*(.45+.95*r));
  float a=smoothstep(-.022,.012,y)*exp(-h*1.35)*(.28+.95*r)*(.35+.85*fold)*(.12+.88*some)+.09*exp(-abs(y)*16.)*smoothstep(-.16,-.04,y)*some;
  vec3 k=mix(vec3(.16,1.,.50),vec3(.10,.74,.62),smoothstep(.10,.60,h)); k=mix(k,vec3(.74,.28,1.08),smoothstep(.30,1.15,h)); return k*a; }
void main(){ vec2 u=gl_FragCoord.xy*uPix; vec3 d=normalize(uRay0+uRayX*u.x+uRayY*u.y); float up=1.;
  // Dans la glace noire : le même ciel, d'autant plus net qu'on la regarde de biais.
  if(d.y<0.){ d.y=-d.y; float F=1.-d.y; F=.04+.96*F*F*F*F*F; up=max(F,.42)*.95*smoothstep(.13,.25,d.y); }
  if(up<=.002||d.y<.03){ o=vec4(0.); return; }
  // Le ciel tourne avec celui qui arrive : zéro est droit derrière le sapin.
  d.xz=vec2(d.x*uTurn.y-d.z*uTurn.x,d.x*uTurn.x+d.z*uTurn.y); float az=atan(d.x,-d.z),el=asin(d.y);
  vec3 c=1.30*curtain(d,az,el,.150,.080,.070,.3)+.36*curtain(d,az,el,.290,.050,.100,1.9)+.36*curtain(d,az,el,.165,.030,.045,3.1);
  c+=vec3(.05,.30,.20)*.10*exp(-abs(el-.24)*7.); o=vec4(c*.115*up*smoothstep(.03,.12,el),1.); }`,
    });
    const quad = new T.Mesh(new T.PlaneGeometry(2, 2), this.material);
    quad.frustumCulled = false;
    this.scene.add(quad);
  }

  get programs() {
    return this.scene;
  }

  /** here : on est de l'autre côté, arrivé. facing : d'où l'on regarde le sapin en arrivant. */
  update(dt: number, here: boolean, calm: boolean) {
    if (!calm) this.clock += dt;
    this.strength = Math.max(0, Math.min(1, this.strength + (here ? dt / RISE : -dt / 0.7)));
  }

  /** Tourne le ciel pour que le plus beau rideau soit derrière le sapin quand on arrive. */
  face(angle: number) {
    this.material.uniforms.uTurn!.value.set(Math.sin(angle), Math.cos(angle));
  }

  /** Renvoie son éclat, et l'image à poser derrière le sapin. */
  draw(r: T.WebGLRenderer, w: number, h: number, moving: boolean): [number, T.Texture] {
    const { target, material } = this;
    const k = Math.min(0.5, Math.sqrt(SMALL / (w * h)));
    const [W, H] = [Math.max(2, Math.round(w * k)), Math.max(2, Math.round(h * k))];
    if (this.strength > 0 && U.uSide.value) {
      const fresh = target.width !== W || target.height !== H;
      if (fresh) target.setSize(W, H);
      // Au repos, une image sur deux suffit : elle glisse si lentement.
      if (fresh || moving || ++this.skip % 2) {
        material.uniforms.uPix!.value.set(1 / W, 1 / H);
        material.uniforms.uT!.value = this.clock;
        r.setRenderTarget(target);
        r.render(this.scene, this.none);
      }
    }
    const s = this.strength;
    return [U.uSide.value ? s * s * (3 - 2 * s) : 0, target.texture];
  }
}
