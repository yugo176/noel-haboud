import * as T from 'three';
import { SPIRAL } from '../render/glsl';
import { BEND, U } from '../render/shared';

/**
 * Le scintillement des ampoules, dans le sapin et dans son reflet.
 * Dessiné par-dessus l'image finie : la guirlande vit sans qu'on redessine une seule aiguille.
 */
export class Sparkle {
  readonly scene = new T.Scene();
  private camera = new T.Camera();
  private uniforms = {
    uCam: { value: new T.Matrix4() },
    uEye: U.uEye,
    uDepth: { value: null as T.Texture | null },
    uSize: { value: new T.Vector2() },
    uPx: { value: 0.002 },
    uTime: { value: 0 },
    uMix: U.uMix,
    uTones: U.uTones,
    uTone: U.uTone,
    uBend: U.uBend,
    uBends: U.uBends,
    /** Hauteur éclairée dans le vrai sapin, profondeur éclairée dans le reflet, éclat du front. */
    uLit: { value: new T.Vector3(-1, 3.4, 0) },
  };

  constructor(bulbs: Float32Array) {
    const count = bulbs.length / 3;
    // Chaque ampoule deux fois : la vraie, puis celle du reflet.
    const at = new Float32Array(count * 8);
    const dice = new Float32Array(count * 8);
    let s = 9;
    const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    for (let i = 0; i < count; i++) {
      const own = [rnd(), rnd(), rnd(), rnd()];
      for (const side of [0, 1]) {
        const o = (i + side * count) * 4;
        at.set([bulbs[i * 3]!, bulbs[i * 3 + 1]!, bulbs[i * 3 + 2]!, side ? -1 : 1], o);
        dice.set(own, o);
      }
    }
    const g = new T.InstancedBufferGeometry();
    g.setAttribute('aQ', new T.Float32BufferAttribute([-1, -1, 1, -1, -1, 1, 1, 1], 2));
    g.setAttribute('aC', new T.InstancedBufferAttribute(at, 4));
    g.setAttribute('aR', new T.InstancedBufferAttribute(dice, 4));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    g.instanceCount = count * 2;
    const m = new T.Mesh(
      g,
      new T.RawShaderMaterial({
        glslVersion: T.GLSL3,
        depthTest: false,
        depthWrite: false,
        side: T.DoubleSide,
        transparent: true,
        // Mode écran : on ajoute de la lumière sans jamais brûler l'image.
        blending: T.CustomBlending,
        blendSrc: T.OneFactor,
        blendDst: T.OneMinusSrcColorFactor,
        uniforms: this.uniforms,
        vertexShader: /* glsl */ `precision highp float; precision highp sampler2D;
in vec2 aQ; in vec4 aC,aR; uniform mat4 uCam; uniform vec3 uEye,uLit,uTones[5],uTone; uniform float uMix; uniform vec2 uSize; uniform float uPx,uTime; uniform sampler2D uDepth;
out vec2 q; flat out vec2 vI; flat out float vMir; flat out vec3 vT;
${SPIRAL}${BEND}
void main(){ q=aQ; vMir=aC.w; vT=uMix>0.?pow(uTones[(gl_InstanceID%${count})%5],vec3(.4545)):uTone; gl_Position=vec4(2.,2.,2.,1.); vI=vec2(0.);
  vec3 P=vec3(aC.x,aC.y*aC.w,aC.z); float d=length(uEye-P); vec3 V=(uEye-P)/d;
  // Le front de lumière grimpe en spirale ; chaque ampoule donne un éclat quand il la dépasse.
  float h=aC.y-twist(aC.xyz,uEye),edge=aC.w>0.?uLit.x:uLit.y,on=smoothstep(edge+.03,edge-.05,h); if(on<=0.) return;
  float past=(edge-h)*5.,burst=aC.w>0.?exp(-past*past)*uLit.z:0.;
  // Est-elle cachée par une branche ? Cinq mesures, pour qu'elle ne clignote pas pendant que l'image s'affine.
  vec4 c=uCam*vec4(P+V*(aC.w>0.?.022:.09),1.); vec2 s=c.xy/c.w*.5+.5; if(abs(c.x)>c.w*1.1||abs(c.y)>c.w*1.1) return; float z=c.z/c.w*.5+.5,see=0.;
  for(int i=0;i<5;i++){ vec2 o=i==0?vec2(0.):vec2(i<3?float(i*2-3):0.,i>2?float(i*2-7):0.)*2.; see+=step(z,textureLod(uDepth,s+o/uSize,0.).r); } see*=.2; if(see<=0.) return;
  // Un souffle lent, et de loin en loin un éclat en croix.
  float breath=.5+.5*sin(uTime*mix(.9,2.3,aR.x)+aR.y*6.283),glint=pow(.5+.5*sin(uTime*mix(.45,1.05,aR.z)+aR.w*6.283),26.);
  vI=vec2(mix(.10,.62,breath*breath)+burst*1.3,glint*.95+burst)*on*see*(aC.w>0.?1.:mix(.62,.40,smoothstep(.5,3.,uLit.x)));
  float r=max(.085,uPx*d*7.); vec3 X=normalize(cross(vec3(0,1,0),V)),Y=aC.w>0.?cross(V,X):vec3(0.,1.7,0.);
  gl_Position=uCam*vec4(P+V*.03+(X*aQ.x+Y*aQ.y)*r,1.); if(uBends>0) gl_Position.y+=2.*bend(s,uSize.x/uSize.y)*gl_Position.w; }`,
        fragmentShader: /* glsl */ `precision highp float; in vec2 q; flat in vec2 vI; flat in float vMir; flat in vec3 vT; out vec4 o;
void main(){ float r2=dot(q,q); if(r2>1.) discard; float fall=1.-r2; fall*=fall;
  float halo=exp(-r2*22.)*.75+exp(-r2*5.)*.16; vec2 a=abs(q); float ray=(exp(-a.x*46.)*exp(-a.y*4.2)+exp(-a.y*46.)*exp(-a.x*4.2))*(vMir>0.?1.:.35);
  vec3 c=min(vec3(1.,.74,.40)*vT,1.2)*halo*vI.x+(vec3(1.,.86,.62)*ray+vec3(1.,.90,.72)*exp(-r2*60.))*mix(vec3(1.),min(vT,1.6),.6)*vI.y; o=vec4(min(c*fall,1.),1.); }`,
      }),
    );
    m.frustumCulled = false;
    this.scene.add(m);
  }

  draw(r: T.WebGLRenderer, camera: T.PerspectiveCamera, depth: T.Texture, w: number, h: number, time: number, front: number, below: number, spark: number) {
    const u = this.uniforms;
    u.uCam.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uDepth.value = depth;
    u.uSize.value.set(w, h);
    u.uTime.value = time;
    u.uLit.value.set(front, below, spark);
    u.uPx.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / h;
    r.setRenderTarget(null);
    r.render(this.scene, this.camera);
  }
}
