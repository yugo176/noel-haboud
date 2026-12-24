import * as T from 'three';
import type { Pipeline } from '../render/pipeline';
import { BENDS, material, U } from '../render/shared';

/** Une branche vient de bouger : sa neige glisse et tombe en poudre. */
interface Fall {
  hook: T.Vector3;
  t: number;
  seed: number;
  /** Quantité de neige, de 0 à 1, et élan de la branche : vers le bas (-) quand une boule s'y pose, vers le haut quand elle s'allège. */
  snow: number;
  push: number;
}

const LONG = 3.4; // secondes avant que le dernier grain ait disparu
const [CLUMPS, VEILS, GRAINS] = [20, 30, 230];

/** Hauteur gagnée par la branche, en mètres : elle ploie, puis se balance de moins en moins. */
export const sway = (t: number, push: number) => (t > 0 && t < LONG ? 0.05 * push * Math.exp(-t * 1.9) * Math.sin(t * 8.2) * Math.min(1, (LONG - t) * 2) : 0);

/** La neige qui tombe des branches, et leur balancement. Dessinée par-dessus l'image finie : aucune aiguille n'est recalculée. */
export class Powder {
  private falls: Fall[] = [];
  private scene = new T.Scene();
  private none = new T.Camera();
  private ready = false;
  private wait = 9; // avant qu'une branche se décharge d'elle-même
  private point = new T.Vector3();
  private uniforms = {
    uVP: { value: new T.Matrix4() },
    uPx: { value: 0.002 },
    uDepth: { value: null as T.Texture | null },
    uOut: { value: new T.Vector2() },
    uHook: { value: new T.Vector3() },
    /** Temps écoulé, quantité, tirage. */
    uFall: { value: new T.Vector3() },
  };

  constructor() {
    const g = new T.InstancedBufferGeometry();
    g.setAttribute('aQ', new T.Float32BufferAttribute([-1, -1, 1, -1, -1, 1, 1, 1], 2));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    let s = 11;
    const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    const count = CLUMPS + VEILS + GRAINS;
    g.setAttribute('aR', new T.InstancedBufferAttribute(Float32Array.from({ length: count * 4 }, rnd), 4));
    g.instanceCount = count;
    const m = new T.Mesh(
      g,
      material({
        uniforms: this.uniforms,
        params: { side: T.DoubleSide, transparent: true, depthTest: false, depthWrite: false, blending: T.CustomBlending, blendSrc: T.OneFactor, blendDst: T.OneMinusSrcAlphaFactor },
        vertex: /* glsl */ `in vec2 aQ; in vec4 aR; uniform vec3 uHook,uFall,uTone; uniform float uPx,uK; uniform highp sampler3D uL; out vec2 q; flat out vec4 vC; flat out vec3 vZ;
void main(){ q=aQ; vIce=1.; gl_Position=vec4(2.,2.,2.,1.); vC=vec4(0.); vZ=vec3(0.); vec4 r=fract(aR+uFall.z*vec4(7.3,3.1,5.7,1.9)); if(r.w>uFall.y) return; float turn=r.z*6.283;
  bool clump=gl_InstanceID<${CLUMPS},veil=!clump&&gl_InstanceID<${CLUMPS + VEILS};
  // Elle part de toute la longueur de la branche, le bout d'abord.
  vec2 o=normalize(uHook.xz+1e-4); float reach=min(1.,length(uHook.xz)*1.6),along=(r.x-.55)*.46*reach; float t=uFall.x-.04-(clump?.10:.34)*(1.-r.x)-(clump?.12:veil?.40:.75)*aR.w*aR.w; if(t<=0.) return;
  vec3 P=uHook+vec3(o.x,0.,o.y)*along+vec3(-o.y,0.,o.x)*(r.y-.5)*mix(.08,.30,r.x)*reach+vec3(0.,.012+.03*r.z,0.);
  // Chacune a sa vitesse de chute : les paquets filent, la poudre flotte.
  float v=clump?1.9:veil?.30+.34*r.y:mix(.38,1.05,r.y*r.y),lag=clump?.45:.22,life=clump?.95:veil?2.3:1.5+1.5*r.w; if(t>life) return;
  // En descendant, elle suit la pente du sapin et passe devant les branches d'en dessous.
  float drop=v*(t-lag*(1.-exp(-t/lag))); P.y-=drop; P.xz+=o*(.05+drop*.40); float loose=1.-exp(-t*1.3);
  P+=vec3(cos(turn)*.10+.05,0.,sin(turn)*.10+.03)*loose*(clump?.25:1.)+vec3(sin(t*2.3+turn),0.,cos(t*1.9+turn*1.7))*(clump?0.:.022)*loose;
  float k=t/life,size,a; if(clump){ size=mix(.010,.024,r.z*r.z)*(1.-.75*k); a=smoothstep(0.,.05,t)*smoothstep(1.,.65,k)*.95; }
  else if(veil){ size=mix(.06,.23,1.-pow(1.-k,2.))*(.7+.6*r.y); a=smoothstep(0.,.45,t)*pow(1.-k,1.3)*.14; }
  else { size=mix(.0034,.0115,r.z*r.z*r.z); a=smoothstep(0.,.10,t)*smoothstep(1.,.45,k)*.90; }
  // La lumière des ampoules proches la dore au passage.
  vec4 l=textureLod(uL,(P-vec3(-1.5,-.1,-1.5))/vec3(3.,3.2,3.),0.); vec3 col=vec3(.36,.46,.68)+vec3(1.,.64,.33)*uTone*(veil?min(l.x*uK*.9,.50):min(l.x*uK*1.5,.95));
  // Un cristal, parfois, attrape l'éclat d'une ampoule.
  if(!clump&&!veil) col*=1.+1.5*pow(.5+.5*sin(t*(7.+9.*r.y)+turn*3.),14.);
  vec3 E=uEye-P; float d=length(E); if(!clump&&!veil) size=min(size,uPx*d*mix(1.3,2.6,r.x)); float rp=max(size,uPx*d*.75); a*=size*size/(rp*rp); vec3 V=E/d,X=normalize(cross(vec3(0,1,0),V)),Y=cross(V,X); vC=vec4(col,a);
  gl_Position=uVP*vec4(P+(X*aQ.x+Y*aQ.y)*rp,1.); vZ=vec3(gl_Position.z/gl_Position.w*.5+.5,veil?1.:clump?2.:0.,turn); }`,
        fragment: /* glsl */ `in vec2 q; flat in vec4 vC; flat in vec3 vZ; uniform highp sampler2D uDepth; uniform vec2 uOut;
void main(){ float r=dot(q,q); vec3 col=vC.rgb; if(vZ.y>1.5){ // Un paquet de neige : bosselé, plus sombre dessous.
    float w=atan(q.y,q.x); r*=1.25+.30*sin(w*2.+vZ.z)+.22*sin(w*3.-vZ.z*2.7)+.12*sin(w*7.+vZ.z*5.); col*=.74+.34*q.y; }
  if(r>1.) discard; float f=vZ.y>1.5?smoothstep(1.,.45,r):vZ.y>.5?(1.-r)*(1.-r):exp(-r*2.6)*(1.-r),z=textureLod(uDepth,gl_FragCoord.xy/uOut,0.).r;
  // Le voile de poudre s'enfonce entre les branches sans montrer de bord.
  float c=6./(120.-119.95*z)-6./(120.-119.95*vZ.x),a=vC.a*f*(vZ.y>.5&&vZ.y<1.5?smoothstep(-.02,.10,c):step(0.,c)); if(a<.003) discard; oS=vec4(col*a,a); }`,
      }),
    );
    m.frustumCulled = false;
    this.scene.add(m);
  }

  /** Une branche bouge. */
  shake(hook: T.Vector3, snow: number, push: number) {
    this.falls.push({ hook: hook.clone(), t: 0, seed: Math.random(), snow, push });
    if (this.falls.length > 6) this.falls.shift();
    this.wait = 11 + 9 * Math.random();
  }

  /** idle : donne une branche bien en vue quand le sapin se repose ; de temps en temps, elle se décharge toute seule. */
  update(dt: number, idle: (() => T.Vector3 | null) | null) {
    for (const f of this.falls) f.t += dt;
    if (this.falls.length) this.falls = this.falls.filter((f) => f.t < LONG);
    if (!idle || (this.wait -= dt) > 0) return;
    const hook = idle();
    if (hook) this.shake(hook, 0.75, 0.55);
    else this.wait = 3;
  }

  /** Où l'image doit onduler : à appeler avant de l'afficher. */
  bend(camera: T.PerspectiveCamera) {
    let n = 0;
    for (const f of this.falls.slice(-BENDS)) {
      const w = sway(f.t, f.push);
      if (!w) continue;
      const p = this.point.copy(f.hook).applyMatrix4(camera.matrixWorldInverse);
      const metre = 1 / (2 * -p.z * Math.tan((camera.fov * Math.PI) / 360));
      p.applyMatrix4(camera.projectionMatrix);
      U.uBend.value[n++]!.set(p.x / 2 + 0.5, p.y / 2 + 0.5, 0.17 * metre, w * metre);
    }
    U.uBends.value = n;
  }

  draw(r: T.WebGLRenderer, camera: T.PerspectiveCamera, pipe: Pipeline) {
    const blank = !this.ready;
    this.ready = true;
    // De l'autre côté, il n'a jamais neigé.
    if (!blank && (!this.falls.length || U.uSide.value)) return;
    const u = this.uniforms;
    u.uVP.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uDepth.value = pipe.depth;
    u.uOut.value.set(pipe.outW, pipe.outH);
    u.uPx.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / pipe.outH;
    r.setRenderTarget(null);
    if (blank) {
      u.uFall.value.set(-1, 0, 0);
      r.render(this.scene, this.none);
    }
    for (const f of this.falls) {
      u.uHook.value.copy(f.hook);
      u.uFall.value.set(f.t, f.snow, f.seed);
      r.render(this.scene, this.none);
    }
  }

  get programs() {
    return this.scene;
  }
}
