import * as T from 'three';
import { U } from '../render/shared';

const NEAR = 16;

/** Flocons dessinés par-dessus l'image finie : ils bougent sans redessiner la scène. */
export class Flakes {
  readonly scene = new T.Scene();
  readonly material: T.RawShaderMaterial;

  constructor(count: number) {
    const g = new T.InstancedBufferGeometry();
    g.setAttribute('aQ', new T.Float32BufferAttribute([-1, -1, 1, -1, -1, 1, 1, 1], 2));
    g.setIndex([0, 1, 2, 1, 3, 2]);
    let s = 3;
    const rnd = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
    const a = new Float32Array(count * 4);
    for (let i = 0; i < a.length; i++) a[i] = rnd();
    g.setAttribute('aR', new T.InstancedBufferAttribute(a, 4));
    g.instanceCount = count;
    this.material = new T.RawShaderMaterial({
      glslVersion: T.GLSL3,
      depthTest: false,
      depthWrite: false,
      side: T.DoubleSide,
      transparent: true,
      blending: T.CustomBlending,
      blendSrc: T.OneFactor,
      blendDst: T.OneMinusSrcAlphaFactor,
      uniforms: { uCam: { value: new T.Matrix4() }, uEye: U.uEye, uL: U.uL, uK: U.uK, uDepth: { value: null }, uFall: { value: 0 }, uFront: { value: 9 }, uTone: U.uTone, uSide: U.uSide, uSize: { value: new T.Vector2() }, uPx: { value: 0.002 }, uTurn: { value: 0 } },
      vertexShader: /* glsl */ `precision highp float; precision highp sampler3D;
in vec2 aQ; in vec4 aR; uniform mat4 uCam; uniform vec3 uEye,uTone; uniform float uFall,uFront,uK,uPx,uTurn,uSide; uniform vec2 uSize; uniform sampler3D uL; out vec2 q; flat out vec3 vC; flat out float vA; flat out float vZ;
void main(){ q=aQ; float v=.55+.9*aR.w; vec3 p=vec3(aR.x,fract(aR.y-uFall*v*.055),aR.z);
  // Une boîte de neige centrée entre l'œil et le sapin.
  vec3 c=vec3(uEye.x*.42,0.,uEye.z*.42); p=vec3((p.x-.5)*9.,p.y*4.6-.15,(p.z-.5)*9.)+c;
  p.x+=.16*sin(uFall*.55*v+aR.z*40.)+.05*sin(uFall*1.7+aR.x*70.); p.z+=.14*cos(uFall*.47*v+aR.x*37.);
  float d=length(uEye-p); vec3 V=(uEye-p)/d,X=normalize(cross(vec3(0,1,0),V)),Y=cross(V,X); float r=.0042+.0075*aR.w*aR.w; float rp=max(r,uPx*d*.8);
  // Les flocons très proches deviennent de grands disques flous.
  float blur=clamp((2.1-d)/1.6,0.,1.); rp*=1.+blur*3.2; vA=(r*r)/(rp*rp)*mix(1.,2.4,blur)*smoothstep(.35,.9,d)*smoothstep(.02,.15,p.y)*.92;
  vec4 l=textureLod(uL,(p-vec3(-1.5,-.1,-1.5))/vec3(3.,3.2,3.),0.); float on=smoothstep(uFront+.05,uFront-.1,p.y);
  // De l'autre côté, plus de neige : une poussière claire qui monte de la glace.
  vA*=1.-.45*uSide; float rr=length(p.xz); vC=mix(vec3(.25,.31,.45),vec3(.42,.36,.28),uSide)+vec3(1.,.62,.30)*uTone*on*(min(l.x*uK*1.6,1.6)+.30*exp(-rr*rr*.55));
  gl_Position=uCam*vec4(p+(X*aQ.x+Y*aQ.y)*rp,1.); vZ=gl_Position.z/gl_Position.w*.5+.5;
  // Quelques flocons passent tout près de l'œil : de grands disques flous, qui balaient l'image quand on tourne.
  if(gl_InstanceID<${NEAR}){ float z=.5+aR.w; vec2 s=vec2(fract(aR.x+uTurn*.55/z+.02*sin(uFall*.6+aR.z*9.))*2.6-1.3,1.25-fract(aR.y+uFall*(.05+.05*aR.w))*2.5); float R=mix(.020,.052,aR.z*aR.z);
    vA=.10*(1.15-aR.z)*smoothstep(1.3,1.1,abs(s.x)); vC=mix(vec3(.40,.50,.72),vec3(1.,.72,.42)*uTone,smoothstep(0.,2.,uFront)*exp(-dot(s,s)*1.3)); vZ=0.; gl_Position=vec4(s+aQ*vec2(R*uSize.y/uSize.x,R),0.,1.); } }`,
      fragmentShader: /* glsl */ `precision highp float; precision highp sampler2D; in vec2 q; flat in vec3 vC; flat in float vA; flat in float vZ; uniform sampler2D uDepth; uniform vec2 uSize; out vec4 o;
void main(){ float a=vA*smoothstep(1.,.25,dot(q,q)); if(a<.004||textureLod(uDepth,gl_FragCoord.xy/uSize,0.).r<vZ) discard; o=vec4(vC*a,a*.8); }`,
    });
    const m = new T.Mesh(g, this.material);
    m.frustumCulled = false;
    this.scene.add(m);
  }

  draw(r: T.WebGLRenderer, camera: T.PerspectiveCamera, depth: T.Texture, w: number, h: number, front: number, turn: number) {
    const u = this.material.uniforms;
    u.uTurn!.value = turn / (Math.PI * 2);
    u.uCam!.value.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    u.uDepth!.value = depth;
    u.uSize!.value.set(w, h);
    u.uFront!.value = front;
    u.uPx!.value = (2 * Math.tan((camera.fov * Math.PI) / 360)) / h;
    r.setRenderTarget(null);
    r.render(this.scene, camera);
  }
}
