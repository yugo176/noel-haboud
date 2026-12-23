import type { Picture, Pictures } from './ordres';

/**
 * Une vitre gelée devant le lac. Un doigt y écrit, puis elle fond et laisse voir la première image de la page.
 * Tout se passe dans une seule passe : le givre, la lumière qui le traverse, le trait du doigt et l'eau de fonte.
 */

const FULL = '#version 300 es\nin vec2 a; out vec2 u; void main(){ u=a*.5+.5; gl_Position=vec4(a,0.,1.); }';
const HEAD = '#version 300 es\nprecision highp float; in vec2 u; out vec4 o;\n';

/**
 * Le givre lui-même, dessiné une seule fois. L'image reçue ne dit que la forme des cristaux et le sens de leur pousse :
 * les nervures naissent ici, en étirant un grain le long de ce sens.
 * Rouge : relief. Bleu : nervures dans les cristaux, buée gelée entre eux.
 */
const GROW = /* glsl */ `${HEAD}uniform sampler2D A,N; uniform vec2 S;
const vec2 E=vec2(.5/1000.,.5/1047.);
/** Distance au bord du cristal, en pixels d'une image large de 1600. Positive dedans. */
float far(vec2 q){ return (texture(A,vec2(q.x,min(q.y*2./3.,2./3.-E.y))).r-.5)*48.; }
/** Sens de la pousse : un axe, sans avant ni arrière. */
vec2 axis(vec2 q){ q=clamp(q,vec2(0.),vec2(1.)); vec2 p=vec2(min(q.x*.5,.5-E.x),max(2./3.+q.y/3.,2./3.+E.y)); vec2 d=normalize(vec2(texture(A,p).r,texture(A,p+vec2(.5+E.x,0.)).r)-.5);
  return normalize(d.x>0.?vec2(1.+d.x,d.y):vec2(d.y,1.-d.x)); }
float soft(vec2 p){ return texture(N,p/512.).b; }
void main(){ float k=S.x/1600.; vec2 P=gl_FragCoord.xy; vec2 v0=axis(P/S); float fine=0.,wide=0.,wf=0.,ww=0.; float L1=13.*k+3.,L2=26.*k+4.;
  for(int s=0;s<2;s++){ vec2 p=P,d=s==0?v0:-v0;
    for(int i=0;i<30;i++){ float n=float(i); if(n>=L2) break; vec2 g=vec2(texelFetch(N,ivec2(p)&511,0).r,texture(N,p/1024.).g); float a=max(0.,1.-n/L1),b=1.-n/L2; fine+=g.x*a; wf+=a; wide+=g.y*b; ww+=b;
      p+=d; vec2 v=axis(p/S); d=dot(v,d)<0.?-v:v; } }
  float fib=clamp(.5+.17*(fine/wf-.5)/.060+.13*(wide/ww-.5)/.034,0.,1.);
  float e=far(P/S),solid=smoothstep(-1.1,1.1,e),rid=pow(clamp(e/6.5,0.,1.),.55);
  float h=clamp(rid*(.72+.28*clamp(1.-e/16.,0.,1.))*(.78+.8*(fib-.5)+.10*(soft(P/k*.19)-.5)),0.,1.)*solid;
  vec4 g=vec4(texelFetch(N,ivec2(P)&511,0).r,texelFetch(N,ivec2(P+vec2(1,0))&511,0).r,texelFetch(N,ivec2(P+vec2(0,1))&511,0).r,texelFetch(N,ivec2(P+1.)&511,0).r);
  float haze=clamp(.30+.40*(dot(g,vec4(.25))-.5)*2.+.22*exp(min(e,0.)/22.)+.24*(soft(P/k*.13+90.)-.5),0.,1.);
  o=vec4(h,0.,mix(haze,fib,solid),1.); }`;

const PANE = /* glsl */ `${HEAD}uniform vec2 R; uniform vec3 C; uniform float t,p,A,A0,Z,E,Z0; uniform sampler2D F,S,D,B,H,M;
const vec3 W=vec3(.2126,.7152,.0722);
vec2 cov(vec2 q,float a){ float s=R.x/R.y; q-=.5; if(s>a) q.y*=a/s; else q.x*=s/a; q+=.5; return vec2(q.x,1.-q.y); }
vec3 L(vec3 x){ return pow(x,vec3(2.2)); }
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y); }
/** Le lac, vu de tout près tant que la vitre est gelée, puis dans son cadre exact. */
vec2 view(vec2 w){ return mix(C.xy,vec2(.5),Z0)+(w-.5)/mix(C.z,1.,Z0); }
void main(){
  vec2 q=cov(u,A),px=1./vec2(textureSize(F,0)); vec2 f=texture(F,q).rb;
  // L'instant où chaque point fond : du centre vers les bords, les pointes avant les tiges.
  vec2 far0=(u-vec2(.5,.45))*vec2(min(R.x/R.y,1.5),1.); float melt=length(far0)*.86+.24*(vn(u*R/R.y*5.)*.6+vn(u*R/R.y*13.+7.)*.4-.5);
  float P=p*1.30-.32,m=melt+.07-.05*f.x-P,k=smoothstep(0.,.16,m); // 1 : gelé, 0 : fondu
  // Le doigt : distance au trait, et ce qui est déjà écrit.
  float bw=min(1.18*R.y,1.05*R.x); vec2 mq=(u-vec2(.5,.485))*R/bw,mt=clamp(vec2(mq.x+.5,.5-mq.y*1088./656.),vec2(.002),vec2(.998)); vec2 mk=vec2(texture(M,vec2(mt.x*.5,mt.y)).r,texture(M,vec2(mt.x*.5+.5,mt.y)).r);
  float dt=(.5-mk.x)*.5+(f.y-.5)*.016-(f.x-.5)*.022,on=smoothstep(0.,.012,E*1.02-mk.y)*step(.02,mk.x);
  float clear=on*smoothstep(.012,-.022,dt),rim=on*smoothstep(-.006,.022,dt)*smoothstep(.085,.03,dt);
  k*=1.-clear*(.965-.05*f.y);
  float thin=smoothstep(0.,.30,m)*(1.-clear),h=f.x*thin;
  vec2 dh=vec2(texture(F,q+vec2(px.x,0)).r-texture(F,q-vec2(px.x,0)).r,texture(F,q-vec2(0,px.y)).r-texture(F,q+vec2(0,px.y)).r)*thin,n=-dh;
  float ice=smoothstep(.02,.25,f.x)*k,film=k*(1.-ice);
  vec2 w=u+vec2(sin(t*.31),cos(t*.23))*.003*(1.-smoothstep(.7,1.,p)),e=n*.05;
  vec3 far=L(texture(B,cov(view(w+e),A0)).rgb),mid=L(texture(D,cov(view(w),A0)).rgb),net=L(texture(S,cov(view(w),A0)).rgb),halo=L(texture(H,cov(view(w+e*2.5),A0)).rgb);
  far*=mix(1.,.80+.40*vn(w*vec2(26.,16.)+vec2(t*.9,-t*.6)),smoothstep(.06,.4,dot(far,W)));
  float night=1.-Z0; halo*=mix(1.,.62,night); vec3 glow=far*(1.+.45*night)+halo*vec3(1.70,.98,.44)*.46*night;
  vec3 bg=mix(mix(glow,mid,smoothstep(0.,.5,Z)),net,smoothstep(.5,1.,Z));
  // La glace laisse passer la lumière par ses nervures, et l'arrête sur ses bords.
  vec3 back=halo*1.35+far*.55,cold=vec3(.026,.052,.118),nn=normalize(vec3(n*3.2,1.)),moon=normalize(vec3(-.5,.75,.5));
  float dif=.55+.75*clamp(dot(nn,moon)-.45,0.,1.);
  vec3 crystal=(back*(.35+1.5*f.y*f.y)+cold*(.35+2.1*f.y)*dif)*(.72+.45*h)*mix(1.,.80,night);
  vec3 veil=mix(bg,mix(far*.50+halo*.9*f.y+cold*(.22+.9*f.y),far*.26+halo*(.12+.62*f.y)+cold*(.20+.95*f.y),night),clamp(film*(.55+.45*f.y),0.,1.));
  vec3 col=mix(veil,crystal,ice*(.80+.16*h));
  // Les bords tournés vers le sapin portent un filet d'or.
  vec2 to=normalize(vec2(.5,.5)-u+1e-4); col+=halo*length(dh)*max(0.,dot(normalize(n+1e-5),to))*5.5;
  col+=vec3(.36,.52,.85)*pow(max(0.,dot(nn,normalize(moon+vec3(0,0,1)))),60.)*.10*ice*f.y;
  // Quelques facettes attrapent la lumière.
  vec2 g=q*vec2(textureSize(F,0))/1.6; float r=hash(floor(g)); if(r>.9972) col+=(halo*10.+vec3(.42,.52,.70))*pow(max(0.,sin(t*(.5+fract(r*7919.)*1.2)+r*9000.)),14.)*smoothstep(.5,.1,length(fract(g)-.5))*(ice+.35*film);
  // L'eau de fonte : un mince bourrelet au bord du givre, qui dévie la lumière.
  float ms=melt+.075-P,wet=smoothstep(-.05,-.004,ms)*(1.-smoothstep(.0,.05,ms)); vec2 wn=normalize(vec2(dFdx(ms),dFdy(ms))+1e-6);
  col=mix(col,L(texture(B,cov(view(w-wn*.022*wet),A0)).rgb)*1.12+halo*.25*max(0.,dot(wn,-to)),wet*.55*(1.-ice));
  // Le givre repoussé par le doigt s'amasse au bord du trait ; dedans, une pellicule d'eau.
  vec2 gn=normalize(vec2(dFdx(dt),dFdy(dt))+1e-6); float gel=smoothstep(0.,.2,m);
  col=mix(col,(cold*2.1+back*1.15)*(.30+1.25*f.y)*(.75+.5*max(0.,dot(gn,normalize(vec2(-.5,.8))))),rim*(.30+.42*f.y)*gel);
  float edge=on*smoothstep(-.045,-.006,dt)*smoothstep(.012,-.004,dt)*gel;
  col=mix(col,L(texture(B,cov(view(w+gn*.02),A0)).rgb)*1.05+halo*night*vec3(1.1,.7,.32)+(halo*.5+vec3(.05,.08,.15))*pow(max(0.,dot(gn,normalize(vec2(.5,-.8)))),3.),edge*.6);
  col*=1.-.46*smoothstep(.36,1.02,length((u-.5)*vec2(1.25,1.1)))*k;
  // La nuit : plus de contraste et de couleur tant que la vitre est gelée, puis l'image exacte du lac.
  float y=dot(col,W); vec3 c=max(mix(vec3(y),col,1.38),0.); y=dot(c,W); c=c*mix(.52,1.12,smoothstep(.02,.34,y))+vec3(-.004,.000,.010)*smoothstep(.0,.05,y); col=mix(col,c,night*.92);
  o=vec4(pow(max(col,0.),vec3(1./2.2))+(hash(gl_FragCoord.xy+t)-.5)/255.,1.); }`;

const UNITS = { net: 'S', flou: 'B', halo: 'H', demi: 'D', mot: 'M' } as const;
/** D'où l'on part : le centre et le grossissement qui remplissent les lettres de lumière. */
const CLOSE = { wide: [0.497, 0.715, 2.5], tall: [0.487, 0.565, 1.55] } as const;
/** Fonte complète : au-delà, il ne reste que l'image du lac. */
export const CLEAR = 1.35;

const clamp = (x: number) => Math.min(1, Math.max(0, x));

export class Pane {
  private gl: WebGL2RenderingContext;
  private program: WebGLProgram;
  private at = new Map<string, WebGLUniformLocation | null>();
  private aspect = 1;

  constructor(readonly canvas: OffscreenCanvas, private tall: boolean) {
    const gl = canvas.getContext('webgl2', { alpha: false, antialias: false, depth: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('Pas de WebGL 2 dans un fil séparé');
    this.gl = gl;
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    this.program = this.link(PANE);
  }

  private link(fragment: string): WebGLProgram {
    const { gl } = this;
    const program = gl.createProgram();
    for (const [type, source] of [[gl.VERTEX_SHADER, FULL], [gl.FRAGMENT_SHADER, fragment]] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, 'a');
    gl.linkProgram(program);
    return program;
  }

  private use(program: WebGLProgram) {
    const { gl } = this;
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(program) || gl.getAttachedShaders(program)?.map((s) => gl.getShaderInfoLog(s)).join('\n') || 'Vitre illisible');
    gl.useProgram(program);
  }

  private texture(unit: number, wrap: number, filter: number) {
    const { gl } = this;
    const t = gl.createTexture();
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
    return t;
  }

  async load(images: Pictures) {
    const { gl } = this;
    const names = Object.keys(images) as Picture[];
    const bitmaps = await Promise.all(names.map((name) => createImageBitmap(images[name], { colorSpaceConversion: 'none', premultiplyAlpha: 'none' })));
    const picture = Object.fromEntries(names.map((name, i) => [name, bitmaps[i]!])) as Record<Picture, ImageBitmap>;
    const size = this.grow(picture.givre);
    this.use(this.program);
    const set = (name: string) => gl.getUniformLocation(this.program, name);
    for (const name of ['R', 'C', 't', 'p', 'A', 'A0', 'Z', 'E', 'Z0']) this.at.set(name, set(name));
    gl.uniform1i(set('F'), 0);
    Object.entries(UNITS).forEach(([name, uniform], i) => {
      this.texture(i + 1, name === 'mot' ? gl.CLAMP_TO_EDGE : gl.MIRRORED_REPEAT, gl.LINEAR_MIPMAP_LINEAR);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, picture[name as Picture]);
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.uniform1i(set(uniform), i + 1);
    });
    this.aspect = picture.net.width / picture.net.height;
    gl.uniform1f(this.at.get('A')!, size);
    gl.uniform1f(this.at.get('A0')!, this.aspect);
    gl.uniform3fv(this.at.get('C')!, CLOSE[this.tall ? 'tall' : 'wide']);
    bitmaps.forEach((b) => b.close());
  }

  /** Dessine le givre dans une image, et renvoie son format. */
  private grow(shape: ImageBitmap): number {
    const { gl } = this;
    const w = Math.min(1600, Math.max(1100, Math.round(Math.max(this.canvas.width, this.canvas.height * 1.43) / 2) * 2));
    const h = Math.round((w * shape.height * 2) / 3 / shape.width);
    const program = this.link(GROW);
    this.use(program);
    this.texture(1, gl.CLAMP_TO_EDGE, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, shape);
    const sheet = gl.getParameter(gl.TEXTURE_BINDING_2D) as WebGLTexture;
    // Deux grains, puis un nuage très doux.
    const grain = new Uint8Array(512 * 512 * 4);
    let s = 8;
    const random = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) >>> 24;
    const cloud = Uint8Array.from({ length: 33 * 33 }, random);
    for (let y = 0, i = 0; y < 512; y++)
      for (let x = 0; x < 512; x++, i += 4) {
        const [a, b] = [x >> 4, y >> 4];
        const ease = (v: number) => v * v * (3 - 2 * v);
        const [f, g] = [ease((x & 15) / 16), ease((y & 15) / 16)];
        const c = (m: number, n: number) => cloud[(m & 31) + 32 * (n & 31)]!;
        grain[i] = random();
        grain[i + 1] = random();
        grain[i + 2] = (c(a, b) * (1 - f) + c(a + 1, b) * f) * (1 - g) + (c(a, b + 1) * (1 - f) + c(a + 1, b + 1) * f) * g;
      }
    const noise = this.texture(2, gl.REPEAT, gl.LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 512, 512, 0, gl.RGBA, gl.UNSIGNED_BYTE, grain);
    const frost = this.texture(0, gl.MIRRORED_REPEAT, gl.LINEAR_MIPMAP_LINEAR);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    const frame = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, frame);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, frost, 0);
    gl.uniform1i(gl.getUniformLocation(program, 'A'), 1);
    gl.uniform1i(gl.getUniformLocation(program, 'N'), 2);
    gl.uniform2f(gl.getUniformLocation(program, 'S'), w, h);
    gl.viewport(0, 0, w, h);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    gl.activeTexture(gl.TEXTURE0);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.deleteFramebuffer(frame);
    gl.deleteTexture(sheet);
    gl.deleteTexture(noise);
    gl.deleteProgram(program);
    return w / h;
  }

  /** time : secondes. written : part du mot déjà écrite, coulures comprises. thaw : fonte, de 0 à CLEAR. */
  draw(time: number, written: number, thaw: number) {
    const { gl, canvas, at } = this;
    const { width: w, height: h } = canvas;
    const back = 1 - clamp(thaw / 1.12);
    gl.viewport(0, 0, w, h);
    gl.uniform2f(at.get('R')!, w, h);
    gl.uniform1f(at.get('t')!, time);
    gl.uniform1f(at.get('p')!, thaw);
    gl.uniform1f(at.get('E')!, written);
    gl.uniform1f(at.get('Z')!, clamp((thaw - 1) / (CLEAR - 1)));
    gl.uniform1f(at.get('Z0')!, 1 - back ** 3 * (4 - 3 * back));
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  /** Rend la puce au sapin. */
  leave() {
    this.gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
}
