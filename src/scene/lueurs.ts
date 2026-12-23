import * as T from 'three';
import { U } from '../render/shared';
import { get, on, type Wish } from '../state';
import { ground } from './ground';
import { FRAMES } from './orbit';

const MANY = 150; // au-delà, les plus anciens dorment au fond du lac
const [NEAR, FAR] = [2.7, 10.2]; // distances au tronc, en mètres : entre l'îlot et la berge
const TALL = 2.75; // hauteur du sapin, en mètres
const BROAD = 0.98; // demi-largeur de ses branches les plus basses
const SPEED = 0.12; // jamais plus vite, en mètres par seconde : c'est un lac endormi
const TAU = Math.PI * 2;
/** La chute d'un vœu : hauteur en mètres, durée en secondes, puis temps passé à s'enfoncer avant de partir vers sa place. */
const DROP = { height: 1.3, time: 2.1, sink: 1.1 };
/** Vert et bleu de chaque teinte, le rouge étant au plus fort : ambres, ors, champagne, or rose. */
const TINTS: [number, number][] = [[0.43, 0.1], [0.46, 0.12], [0.5, 0.15], [0.53, 0.17], [0.63, 0.3], [0.42, 0.21]];

const clamp = (x: number, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, x));
const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
const ease = (x: number) => clamp(x) ** 2 * (3 - 2 * clamp(x));

/** Quatre nombres tirés du vœu lui-même : sa lumière est la même à chaque visite. */
function dice(id: string): [number, number, number, number] {
  let s = 2166136261;
  for (const c of id) s = Math.imul(s ^ c.codePointAt(0)!, 16777619);
  const roll = () => (s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 4294967296;
  return [roll(), roll(), roll(), roll()];
}

/** Un point du lac, ou de l'image. */
type Spot = [number, number];
const gap = ([x, y]: Spot, [u, v]: Spot) => Math.hypot(u - x, v - y);

interface Light {
  wish: Wish;
  /** Numéro d'arrivée : il lui donne une direction, une fois pour toutes. */
  rank: number;
  dice: [number, number, number, number];
  /** Le point du lac autour duquel elle flâne (rien tant qu'elle n'a pas de place), celui qu'elle rejoint doucement, et sa vitesse. */
  base: Spot;
  home: Spot;
  speed: number;
  /** Temps passé à dériver : il s'arrête pendant qu'on lit le vœu. */
  life: number;
  /** Secondes à attendre avant de s'allumer, puis depuis lesquelles elle est mal placée, puis éclat, de 0 à 1. */
  wait: number;
  lost: number;
  on: number;
  /** De 0 à 1 quand on lit ce vœu, un peu moins sous la souris ; de 1 à 0 quand il vient d'être confié. */
  read: number;
  fresh: number;
  /** Place et profondeur sous la glace, éclat. */
  x: number;
  z: number;
  depth: number;
  glow: number;
  /** Point de la glace où on la voit, puis sa place dans l'image. */
  seen: Spot;
  shown: Spot;
}

/** D'où l'on regarde : direction, hauteur, demi-largeur de l'image à un mètre. */
interface View {
  facing: number;
  height: number;
  wide: number;
  /** Distance au tronc quand on n'est pas zoomé, et jusqu'où une lumière peut descendre dans l'image : dessous, il y a les mots. */
  rest: number;
  low: [left: number, right: number];
  /** Écran en hauteur : on voit peu de lac de chaque côté du reflet. */
  tall: boolean;
}

/** Commun aux trois dessins : les fissures du lac, et la lumière posée sur l'image avec la même pellicule qu'elle. */
const SHARED = /* glsl */ `precision highp float; precision highp sampler2D; precision highp sampler3D;
uniform sampler2D uDepth,uIce; uniform sampler3D uGrain; uniform mat4 uCam; uniform vec2 uSize; uniform vec3 uEye; uniform float uPx; out vec4 o;
bool hidden(float z){ return textureLod(uDepth,gl_FragCoord.xy/uSize,0.).r<z-2e-5; }
/** Grandes et petites fissures : le trait, sa lueur, et la paroi qui descend dans l'épaisseur, relue un peu plus bas le long du regard. */
float cracks(vec2 uv,vec4 b,vec2 f,vec3 V,float dist,float px){ vec2 c=max(vec2(0.),b.rg*.12-.0050),w=vec2(max(.0062,.0008+.00085*dist));
  vec2 line=(1.-smoothstep(vec2(0.),w+f,c))*w/(w+f*.5),soft=(1.-b.rg)*(1.-b.rg); soft*=soft;
  float wall=0.; if(b.r<.40) wall=max(0.,1.-textureLod(uIce,uv+V.xz/max(.35-V.y,.2)*(.030/29.),px+6.7).r*3.);
  return .54*line.x+.22*line.y+.15*soft.x+.07*soft.y+.20*wall*wall; }
/** Finesse de lecture des images pour un pixel posé sur la glace : dans une branche, la puce ne sait pas la trouver seule. */
float fine(vec3 V,float dist){ return log2(dist*uPx)-.5*log2(max(.02,-V.y)); }
/** L'or recouvre le bleu au lieu de s'y ajouter : la glace ne devient pas grise, et rien ne brûle. */
void shine(vec2 tint,float a){ vec3 c=mix(vec3(1.,.42,.09),vec3(1.,tint),min(1.,a*3.))*a*1.6; c=sqrt(c*(2.51*c+.03)/(c*(2.43*c+.59)+.14));
  c=max(vec3(0.),c+(fract(52.9829189*fract(dot(gl_FragCoord.xy+37.,vec2(.06711056,.00583715))))-.5)/255.); o=vec4(c,min(1.,c.r*.85)); }
`;

/** Une lumière sous la glace : le rectangle est posé sur le lac, et chaque pixel cherche ce que l'œil voit au travers. */
const LAKE = {
  vertex: /* glsl */ `precision highp float;
in vec2 aQ; in vec4 aL,aS; in float aR; uniform mat4 uCam; uniform vec3 uEye; out vec2 q,u; flat out vec4 vL,vS; flat out vec2 vF; flat out vec4 vR;
void main(){ u=aQ; vL=aL; vS=aS; vF=normalize(uEye.xz-aL.xy);
  // Du point de la glace juste au-dessus d'elle à celui où on la voit. Celle qu'on lit éclaire plus loin.
  float far=.68*(1.+.8*aR); q=(aL.xy+aS.xy)*.5+vec2(vF.y,-vF.x)*aQ.x*far+vF*aQ.y*(far+length(aS.xy-aL.xy)*.5); gl_Position=uCam*vec4(q.x,.004,q.y,1.);
  // Direction de l'œil et sa distance au tronc : de quoi retrouver le contour du sapin dans la glace.
  float away=length(uEye.xz); vR=vec4(aR,uEye.xz/away,away); }`,
  fragment: /* glsl */ `${SHARED}in vec2 q,u; flat in vec4 vL,vS; flat in vec2 vF; flat in vec4 vR; uniform float uTall,uClock;
void main(){ if(dot(u,u)>1.||hidden(gl_FragCoord.z)) discard;
  vec2 uv=q/29.+.5,m=q-vL.xy; vec4 b=texture(uIce,uv); vec2 f=fwidth(b.rg)*.12; vec3 V=vec3(q.x,0.,q.y)-uEye; float dist=length(V); V/=dist;
  float h=abs(vL.z)+.03,r2=dot(m,m),x=1./(1.+r2/(h*h)),px=fine(V,dist),a=0.,far=1.+.8*vR.x;
  // Les fissures portent la lumière plus loin que le givre, couché en fines aiguilles.
  float run=max(0.,1.-r2*2.16/(far*far)),R=.42+.42*h,pool=max(0.,1.-r2/(R*R)); if(min(b.r,b.g)<1.) a=run*run*mix(x,sqrt(x),vR.x)*cracks(uv,b,f,V,dist,px);
  pool*=pool*x*sqrt(x)*b.a; if(pool>.004) a+=(pool-.004)*.24*(.20+1.6*smoothstep(.34,.70,textureLod(uGrain,vec3(dot(q,vec2(.80,.60))*3.,dot(q,vec2(-.60,.80))*11.,.7),px+8.).a));
  // Le reflet du sapin passe devant : dans son contour, il ne reste d'elle que son cœur.
  float along=dot(q,vR.yz),lean=1./max(.1,vR.w-along),veil=1.-.8*smoothstep(-.16,.10,${BROAD}*(1.-uEye.y*along*lean/${TALL})-abs(q.x*vR.z-q.y*vR.y)*vR.w*lean)*step(0.,along); a*=veil;
  // La lumière elle-même : le regard plie en entrant dans la glace, et le relief de la surface le dévie encore un peu.
  vec2 k=q-vS.xy; float r=length(k); k=vec2(k.x*vF.y-k.y*vF.x,dot(k,vF)); float low=V.y*V.y,down=.4173+.5827*low;
  if(vL.z>0.&&k.x*k.x+k.y*k.y*down<.26){ float F=1.+V.y,F2=F*F; k+=(textureLod(uGrain,vec3(q*1.1,.3),0.).rb-.5)*.024; k*=k;
    float d=k.x+k.y*down,e=k.x+k.y*low,halo=max(0.,1.-d/.23),rc=max(.010,uPx*dist*1.15),y=e/(rc*rc); halo*=halo*halo;
    a+=smoothstep(.0,.05,vL.z)*(.96-.96*F2*F2*F)*(mix(1.,.45,b.a)*(5./(1.+y*y)+.00042*halo/(e+.0004))+(.024-.012*uTall)*veil*halo/(sqrt(d)+.045)); }
  a*=vL.w;
  // Celle qu'on lit, ou que la souris a trouvée, porte un anneau d'or qui respire, gravé dans le givre.
  if(vR.x>.01){ vec4 n=texture(uGrain,vec3(q*.9,.1)); float w=.0032,g=w+fwidth(r)*.6,c=r-.30+.10*uTall-.016*sin(uClock*1.25)-(n.r-.5)*.03,y=c/g;
    a+=vR.x*(exp(-y*y)*w/g*1.25+.05*exp(-c*c*900.))*mix(.22,1.,smoothstep(.38,.60,n.a)); }
  shine(vS.zw,a*(1.-b.b)); }`,
};

/** Le vœu vient de toucher la glace : une onde d'or s'élargit, et les fissures alentour s'allument un instant. */
const RING = {
  vertex: 'precision highp float; in vec2 aQ; uniform mat4 uCam; uniform vec3 uAt; out vec2 m,q; void main(){ m=aQ*2.; q=uAt.xz+m; gl_Position=uCam*vec4(q.x,.004,q.y,1.); }',
  fragment: /* glsl */ `${SHARED}in vec2 m,q; uniform float uT; uniform vec2 uTint;
void main(){ float r=length(m),t=uT-${DROP.time.toFixed(2)},fade=1.-r*.5; if(fade<=0.||hidden(gl_FragCoord.z)) discard;
  vec2 uv=q/29.+.5; vec4 b=texture(uIce,uv); vec3 V=vec3(q.x,0.,q.y)-uEye; float dist=length(V); V/=dist;
  // Une crête fine, un sillage doux derrière elle, plus ou moins vifs selon la glace.
  float wide=1.05*(1.-exp(-t*1.7)),f=fwidth(r),w=.005+.006*t,y=(r-wide)/(w+f*.6),back=max(0.,wide-r);
  float ring=(exp(-y*y)*w/(w+f*.6)+step(r,wide)*exp(-back*9.)*.10)*exp(-t*2.3)*mix(.25,1.,smoothstep(.36,.62,texture(uGrain,vec3(q*.6,.1)).a))*(1.+2.*b.a);
  float front=2.3*(1.-exp(-t*1.7)),lit=smoothstep(front,front-.35,r)*min(1.,t*9.)*exp(-t*1.25)*fade*fade;
  shine(uTint,(ring*.60+lit*(cracks(uv,b,fwidth(b.rg)*.12,V,dist,fine(V,dist))*1.45+b.a*.12))*(1.-b.b)); }`,
};

/** La goutte de lumière qui tombe et le fil d'or qu'elle laisse. Dans la glace, son reflet monte à sa rencontre. */
const EMBER = {
  vertex: `precision highp float; in vec2 aQ; uniform mat4 uCam; uniform vec3 uAt,uEye; out vec2 p; out vec3 P;
void main(){ p=aQ*vec2(.42,${(DROP.height + 0.3).toFixed(2)}); vec2 f=normalize(uEye.xz-uAt.xz); P=uAt+vec3(f.y*p.x,p.y,-f.x*p.x); gl_Position=uCam*vec4(P,1.); }`,
  fragment: /* glsl */ `${SHARED}in vec2 p; in vec3 P; uniform float uT; uniform vec2 uTint;
const float H=${DROP.height.toFixed(2)},E=${DROP.time.toFixed(2)};
float sway(float t){ return (.075*sin(t*2.6+.5)+.018*sin(t*5.9))*(1.-t/E); }
/** Lueur de la goutte, puis le fil là où elle vient de passer, de plus en plus pâle. */
float drop(vec2 p,float t,float px){ float at=H*(1.-pow(t/E,1.5)); vec2 e=vec2(p.x-sway(t),p.y-at); if(e.y>0.) e.y*=.72;
  float d=dot(e,e),rc=max(.0078,px*1.1),k=d/(rc*rc),halo=max(0.,1.-d/.10),a; halo*=halo*halo; a=5./(1.+k*k)*smoothstep(E+.10,E,uT)+.00040*halo/(d+.0004)+.0065*halo/(sqrt(d)+.05);
  if(p.y>at&&p.y<H){ float past=E*pow(1.-p.y/H,.6667),lag=t-past,w=max(.0022+.010*lag,px*.8),x=(p.x-sway(past))/w; a+=exp(-x*x-lag*3.4)*.00044/w*smoothstep(H,H-.12,p.y); } return a; }
void main(){ float z=gl_FragCoord.z,t=min(uT,E),px=uPx*length(P-uEye),a=drop(p,t,px);
  if(p.y<0.){ vec3 V=P-uEye,Q=uEye+V*uEye.y/(uEye.y-P.y); vec4 b=texture(uIce,Q.xz/29.+.5),c=uCam*vec4(Q.x,.004,Q.z,1.); z=c.z/c.w*.5+.5;
    float F=1.+normalize(V).y,F2=F*F; a+=drop(vec2(p.x,-p.y),t,px)*(.04+.96*F2*F2*F)*(1.-b.b)*(1.-.6*b.a)*smoothstep(0.,-.07,p.y); }
  // Un peu de marge : la glace, juste derrière la goutte, ne doit pas la couper.
  if(hidden(z-2e-4)) discard; shine(uTint,a*smoothstep(0.,.5,uT)*smoothstep(E+.35,E,uT)); }`,
};

/**
 * Les vœux confiés au lac : chacun est une petite lumière qui dérive sous la glace.
 * Dessinées par-dessus l'image finie, elles vivent sans qu'on redessine le sapin.
 */
export class Lueurs {
  readonly scene = new T.Scene();
  private flat = new T.Camera();
  /** Du plus récent, tout près du sapin, au plus ancien. */
  private lights: Light[] = [];
  private next = 0;
  private awake = false;
  private clock = 0;
  /** Prévenue quand un vœu confié touche la glace. */
  onLand: () => void = () => {};
  /** De 0 à 1 quand on lit un vœu, un peu moins quand il en tombe un ou qu'on décore le sapin : les autres s'effacent. */
  private hush = 0;
  /** Combien elles sont, sans à-coup. */
  private crowd = 0;
  /** Le vœu qui tombe, et depuis combien de temps. */
  private fall: { light: Light; t: number } | null = null;
  /** La souris qui survole le lac sans rien tenir, ou le doigt posé, et le vœu qu'ils ont trouvé. */
  private mouse: Spot | null = null;
  private over: Wish | null = null;
  private calm = matchMedia('(prefers-reduced-motion: reduce)');
  private finger = matchMedia('(pointer: coarse)');
  private ready = false;
  /** Par lumière : place, profondeur et éclat, puis point où on la voit et teinte, puis si on la lit. */
  private at = new T.InstancedBufferAttribute(new Float32Array((MANY + 1) * 4), 4).setUsage(T.DynamicDrawUsage);
  private look = new T.InstancedBufferAttribute(new Float32Array((MANY + 1) * 4), 4).setUsage(T.DynamicDrawUsage);
  private read = new T.InstancedBufferAttribute(new Float32Array(MANY + 1), 1).setUsage(T.DynamicDrawUsage);
  private lake: T.Mesh<T.InstancedBufferGeometry>;
  private ring: T.Mesh;
  private ember: T.Mesh;
  private uniforms = {
    uCam: { value: new T.Matrix4() },
    uEye: U.uEye,
    uGrain: U.uGrain,
    uDepth: { value: null as T.Texture | null },
    uIce: { value: null as T.Texture | null },
    uSize: { value: new T.Vector2() },
    uPx: { value: 0.002 },
    /** 1 sur un écran en hauteur : la brume d'or et l'anneau s'y font plus petits, pour ne pas couvrir le reflet du sapin. Puis l'heure. */
    uTall: { value: 0 },
    uClock: { value: 0 },
    /** Point de chute du dernier vœu confié, secondes depuis qu'il tombe, teinte. */
    uAt: { value: new T.Vector3() },
    uT: { value: 0 },
    uTint: { value: new T.Vector2() },
  };

  /** pattern : le dessin de la glace, ses fissures et son givre. */
  constructor(private canvas: HTMLCanvasElement, private camera: T.PerspectiveCamera, pattern: T.Texture) {
    this.uniforms.uIce.value = pattern;
    // Un carré pour la goutte ; un octogone pour ce qui est rond : moins de pixels à calculer pour rien.
    const add = ({ vertex, fragment }: typeof LAKE, sides: number) => {
      const g = new T.InstancedBufferGeometry();
      const turns = Array.from({ length: sides }, (_, i) => ((i + 0.5) * TAU) / sides);
      g.setAttribute('aQ', new T.Float32BufferAttribute(turns.flatMap((a) => [Math.cos(a), Math.sin(a)].map((x) => x / Math.cos(Math.PI / sides))), 2));
      g.setIndex(turns.slice(2).flatMap((_, i) => [0, i + 1, i + 2]));
      g.instanceCount = 1;
      const m = new T.Mesh(
        g,
        new T.RawShaderMaterial({
          glslVersion: T.GLSL3,
          vertexShader: vertex,
          fragmentShader: fragment,
          uniforms: this.uniforms,
          depthTest: false,
          depthWrite: false,
          side: T.DoubleSide,
          transparent: true,
          blending: T.CustomBlending,
          blendSrc: T.OneFactor,
          blendDst: T.OneMinusSrcAlphaFactor,
        }),
      );
      m.frustumCulled = false;
      this.scene.add(m);
      return m;
    };
    this.lake = add(LAKE, 8);
    this.lake.geometry.setAttribute('aL', this.at).setAttribute('aS', this.look).setAttribute('aR', this.read);
    this.ring = add(RING, 8);
    this.ember = add(EMBER, 4);
    on('voeux', (wishes) => this.keep(wishes));
    on('phase', (phase) => {
      this.awake = phase === 'allume';
      if (this.awake) this.kindle(this.lights);
    });
    on('confie', (wish) => wish && this.awake && this.drop(wish));
    // Le doigt qui se pose réveille la lumière qu'il touche, comme la souris qui passe.
    for (const sign of ['pointerdown', 'pointermove'] as const)
      canvas.addEventListener(sign, (e) => (this.mouse = sign === 'pointermove' && e.pointerType === 'mouse' && e.buttons ? null : [e.clientX, e.clientY]));
    canvas.addEventListener('pointerleave', () => (this.mouse = null));
  }

  private light(wish: Wish): Light {
    return { wish, rank: this.next++, dice: dice(wish.id), base: [NaN, NaN], home: [0, 0], speed: 0, life: 0, wait: 0, lost: 0, on: 0, read: 0, fresh: 0, x: 0, z: 0, depth: 0.4, glow: 0, seen: [0, 0], shown: [9, 9] };
  }

  /** Les lumières s'allument l'une après l'autre, depuis l'îlot vers le large. Chacune choisit sa place à ce moment-là. */
  private kindle(lights: Light[]) {
    lights.forEach((l, i) => Object.assign(l, { base: [NaN, NaN], shown: [9, 9], on: 0, glow: 0, wait: 0.3 + (2.7 * i) / Math.max(6, lights.length) }));
  }

  /** La liste a changé : chaque vœu déjà là garde sa lumière. */
  private keep(wishes: Wish[]) {
    const known = new Map(this.lights.map((l) => [l.wish.id, l]));
    // Du plus ancien au plus récent : les numéros se suivent.
    this.lights = wishes.slice(0, MANY).reverse().map((w) => known.get(w.id) ?? this.light(w)).reverse();
    this.kindle(this.lights.filter((l) => !known.has(l.wish.id)));
  }

  /** Un vœu vient d'être confié : il descend sous nos yeux au lieu de s'allumer avec les autres. */
  private drop(wish: Wish) {
    const l = this.lights.find((x) => x.wish.id === wish.id) ?? this.light(wish);
    if (!this.lights.includes(l)) this.lights.unshift(l);
    Object.assign(l, { base: [NaN, NaN], shown: [9, 9], wait: 0, fresh: 1 });
    if (this.calm.matches) return;
    const view = this.view();
    const { height, wide, rest, low, tall } = view;
    // Il tombe à côté du sapin, loin des autres ; plus près de l'îlot si l'on regarde de haut, pour rester dans l'image.
    // Sur un grand écran, toujours à gauche : à droite, le panneau où l'on vient d'écrire est encore là.
    const near = lerp(4.1, 2.8, clamp((height - 0.9) / 1.4));
    let from: Spot = [0, 0];
    let most = -1;
    for (const way of tall ? [1, -1] : [-1])
      for (const along of [near, near * 0.88, near * 0.76])
        for (const out of [0.24, 0.32, 0.4, 0.48]) {
          const spot: Spot = [way * Math.min(0.8 * wide, BROAD / rest + out * wide), Math.min(height / (rest - along), low[way < 0 ? 0 : 1])];
          const at = this.under(spot, 0, view);
          const free = Math.min(this.free(l, spot), this.free(l, this.show(this.through(...at, 0.55), view)));
          if (free < most + 0.005) continue;
          [most, from, l.base] = [free, spot, at];
        }
    l.home = this.room(l, view, from);
    this.uniforms.uAt.value.set(l.base[0], 0, l.base[1]);
    this.uniforms.uTint.value.fromArray(this.tint(l));
    this.fall = { light: l, t: 0 };
  }

  private tint(l: Light) {
    return TINTS[Math.floor(l.dice[0] * TINTS.length)]!;
  }

  private view(): View {
    const { x, y: height, z } = this.camera.position;
    // De l'autre côté de la glace, l'image est en miroir : le premier nombre y devient négatif.
    const wide = Math.abs(1 / this.camera.projectionMatrix.elements[0]!);
    const tan = 1 / this.camera.projectionMatrix.elements[5]!;
    const tall = wide < 0.3;
    const rest = Math.max(FRAMES.rest.tall / tan, FRAMES.rest.wide / wide);
    const down = (part: number) => Math.tan(Math.atan(part * tan) + Math.atan((height - FRAMES.rest.target) / rest));
    // Les mots sont posés en bas, à gauche sur un grand écran, d'un bord à l'autre sur un téléphone : elles restent au-dessus.
    return { facing: Math.atan2(x, z), height, wide, rest, low: [down(tall ? 0.56 : 0.5), down(tall ? 0.56 : 0.77)], tall };
  }

  /** Combien de vœux, parmi les plus récents, restent devant les yeux. Les autres sont partout sur le lac : à nous de tourner. */
  private front({ tall }: View) {
    return tall ? 4 : Math.round(lerp(10, 6, ease((this.lights.length - 10) / 10)));
  }

  /** Place dans l'image du bord du reflet du sapin, qui s'amincit en venant vers nous. */
  private edge(y: number, { height, rest }: View) {
    return (BROAD * clamp(1 - (y * rest - height) / TALL)) / rest;
  }

  /** Une bonne place devant les yeux : de part et d'autre du reflet, la plus loin possible des autres lumières. from : d'où elle part. */
  private room(l: Light, view: View, from?: Spot): Spot {
    const { height, wide, rest, low, tall } = view;
    // Peu nombreuses, elles viennent au premier plan ; ensuite, elles s'étagent jusqu'à l'îlot.
    const many = ease((Math.min(this.lights.length, this.front(view)) - 3) / 6);
    let best = -9;
    let place: Spot = [0, 0];
    for (let k = 0; k < 24; k++) {
      const [a, b] = [(l.dice[1] + k * 0.6180339887) % 1, (l.dice[2] + k * 0.7548776662) % 1];
      const deep = low[k % 2 ? 0 : 1];
      const y = lerp(Math.min(height / (rest - (tall ? 3.4 : lerp(3.9, 2.2, many))), deep * 0.8), deep, b);
      const hi = (tall ? 0.84 : lerp(0.55, 0.86, many)) * wide;
      const lo = Math.min(hi, Math.max(this.edge(y, view) + (tall ? 0.14 : 0.32) / rest, (tall ? 0.6 : lerp(0.36, 0.2, many)) * wide));
      const spot: Spot = [(k % 2 ? -1 : 1) * lerp(lo, hi, a), y];
      const at = this.under(spot, 0.3 + 0.48 * l.dice[3], view);
      // Assez loin de toutes, elle préfère la gauche : à droite s'ouvre le panneau des vœux. Jamais sous la neige de l'îlot.
      const good = Math.min(0.22, this.free(l, spot)) - (from ? 0.2 * gap(from, spot) : tall || k % 2 ? 0 : 0.02) - Math.max(0, NEAR - Math.hypot(...at));
      if (good > best) [best, place] = [good, at];
    }
    return place;
  }

  /** Distance, dans l'image, entre un point et la plus proche des autres lumières. */
  private free(l: Light, spot: Spot) {
    return this.lights.reduce((d, o) => (o === l ? d : Math.min(d, gap(o.shown, spot))), 9);
  }

  /** Sa place sur le lac : le nombre d'or les répartit, les plus anciennes au large, et elles tournent toutes ensemble autour de l'îlot. */
  private spread(l: Light, i: number): Spot {
    const n = this.lights.length;
    const far = Math.min(FAR, NEAR + 0.5 + 0.8 * Math.sqrt(n));
    const r = Math.sqrt(lerp(NEAR ** 2, far ** 2, (i + 0.5) / n));
    const angle = (l.rank + 1.09) * 0.6180339887 * TAU + (this.calm.matches ? 0 : this.clock * 0.008);
    return [Math.sin(angle) * r, Math.cos(angle) * r];
  }

  /** Avance d'une image. */
  update(dt: number) {
    if (!this.awake && !this.lights.some((l) => l.on)) return;
    // La souris est lue dix fois par seconde : c'est bien assez pour un curseur.
    const before = Math.floor(this.clock * 10);
    this.clock += dt;
    if (Math.floor(this.clock * 10) > before) this.hover();
    // De l'autre côté de la glace, on ne les verrait pas à travers elle : elles s'éteignent le temps du voyage.
    const lit = this.awake && !get('dessous') && !get('passage');
    const above = this.fall && this.fall.t < DROP.time;
    if (this.fall && ((this.fall.t += dt) > 9 || !lit)) this.fall = null;
    if (above && this.fall && this.fall.t >= DROP.time) this.onLand();
    const reading = get('voeu')?.id;
    const near = (x: number, to: number) => x + (to - x) * (1 - Math.exp(-dt * 3));
    const landed = this.fall ? this.fall.t - DROP.time : 9;
    this.hush = near(this.hush, reading ? 1 : this.lights.some((l) => l.fresh > 0.45) ? 0.8 : get('outil') ? 0.57 : 0);
    this.crowd = near(this.crowd, this.lights.length);
    const view = this.view();
    const front = this.front(view);
    this.lights.forEach((l, i) => {
      // Éteinte, elle attend sur place : l'œil traverse la glace, et il n'y a plus de bonne place à chercher.
      if (!lit && !l.on) {
        l.glow = 0;
        return;
      }
      /** Secondes depuis qu'il a touché la glace ; négatif tant qu'il tombe. */
      const since = this.fall?.light === l ? landed : 9;
      const mine = l.wish.id === reading;
      const astray = isNaN(l.base[0]) ? 2 : lit && since > 3.5 ? this.astray(l, i, i < front, mine, view) : 0;
      l.lost = astray ? l.lost + dt : 0;
      // Le regard a tourné : elle s'éteint où elle est et se rallume devant nous, chacune à son tour. Rien ne court sur le lac.
      const leaving = astray && landed > 3.5 && (mine || l.lost > 0.3 + 1.2 * l.dice[0]);
      if (leaving && astray > 1) l.on = 0;
      if (!lit || (leaving && l.on)) l.on = Math.max(0, l.on - dt / 0.8);
      else if ((l.wait -= dt) <= 0) {
        if (astray && !l.on) this.settle(l, i < front || mine ? this.room(l, view) : this.spread(l, i), view);
        l.on = since < 0 ? 1 : Math.min(1, l.on + dt / 1.5);
      }
      if (isNaN(l.base[0])) return;
      l.read = near(l.read, mine ? 1 : l.wish === this.over ? 0.35 : 0);
      if (since >= 0) l.fresh *= Math.exp(-dt * 0.2);
      this.drift(l, i, i < front, since, dt, view);
      this.shine(l, since, view);
    });
  }

  private settle(l: Light, [x, z]: Spot, view: View) {
    const [dx, dz] = this.stroll(l, view);
    const base = [x - dx, z - dz];
    Object.assign(l, { base, home: [...base], speed: 0, lost: 0 });
  }

  /** Sa flânerie, en mètres. Sur un écran étroit elle a moins de place : elle va moins loin. */
  private stroll({ life: t, dice: [a, b, c, d] }: Light, { wide }: View): Spot {
    const k = Math.min(1, wide * 2);
    return [k * (0.17 * Math.sin(t * (0.11 + 0.05 * a) + b * 9) + 0.06 * Math.sin(t * 0.31 + c * 9)), k * (0.17 * Math.cos(t * (0.1 + 0.05 * c) + a * 9) + 0.06 * Math.sin(t * 0.27 + d * 9))];
  }

  /** Est-elle là où il faut ? 0 : oui. 1 : on la voit, mais mal. 2 : on ne la voit plus, elle peut changer de place sans attendre. */
  private astray(l: Light, i: number, front: boolean, mine: boolean, view: View) {
    const { height, wide, rest } = view;
    const [x, y] = [Math.abs(l.shown[0]), l.shown[1]];
    const low = view.low[l.shown[0] < 0 ? 0 : 1];
    const along = rest - height / y;
    const gone = x > 1.12 * wide || y > low * 1.4 || (along < 1.2 && x * rest < BROAD * 0.8);
    if (mine) return gone ? 2 : 0;
    if (!front) return gone && gap(l.base, this.spread(l, i)) > 1.6 ? 2 : 0;
    if (gone) return 2;
    return x > 0.97 * wide || y > low * 1.15 || along < 1.4 || x < 0.7 * this.edge(y, view) ? 1 : 0;
  }

  /** La mène doucement vers sa place, en flânant. */
  private drift(l: Light, i: number, front: boolean, since: number, dt: number, view: View) {
    const { facing, wide, tall } = view;
    // Pendant qu'un vœu tombe, les autres retiennent leur souffle : aucun ne vient se mettre dessous.
    const go = this.calm.matches || (this.fall && this.fall.t < DROP.time + DROP.sink) ? 0 : dt * (1 - l.read);
    const place = front ? l.home : this.spread(l, i);
    if (gap(l.base, place) < 1.6) l.home = place;
    // Deux voisines qui se touchent dans l'image s'écartent de côté, très lentement : on ne confond pas deux vœux.
    let push = 0;
    const [x, y] = l.shown;
    const room = tall ? 0.05 : 0.08;
    for (let j = 0; i < 20 && j < Math.min(20, this.lights.length); j++) {
      const o = this.lights[j]!;
      if (o !== l) push += Math.max(0, 1 - gap(o.shown, l.shown) / room) * (x < o.shown[0] ? -1 : 1);
    }
    // Celles de devant restent entre le reflet du sapin et le bord de l'image.
    if (front) push += Math.sign(x) * (clamp((this.edge(y, view) + 0.02 - Math.abs(x)) * 40) - clamp((Math.abs(x) - 0.88 * wide) * 40)) * 2;
    push = clamp(push, -1, 1) * SPEED * go;
    l.home[0] += Math.cos(facing) * push;
    l.home[1] -= Math.sin(facing) * push;
    // Elle part sans hâte, et ralentit longtemps avant d'arriver.
    const left = gap(l.base, l.home);
    l.speed += (Math.min(SPEED, left * 0.5) - l.speed) * (1 - Math.exp(-go * 1.2));
    const step = Math.min(1, (l.speed * go) / (left || 1));
    l.base = [lerp(l.base[0], l.home[0], step), lerp(l.base[1], l.home[1], step)];
    l.life += go;
    const [dx, dz] = this.stroll(l, view);
    const roam = ease((since - DROP.sink) / 4);
    l.x = l.base[0] + roam * dx;
    l.z = l.base[1] + roam * dz;
    l.depth = (0.3 + 0.48 * l.dice[3] + 0.06 * Math.sin(l.life * 0.17 + l.dice[0] * 9)) * (1 - Math.exp(-Math.max(0, since) * 1.1)) + 0.004;
    // Au-dessus de la glace, la profondeur est négative.
    if (since < 0) l.depth = -DROP.height * (1 - (1 + since / DROP.time) ** 1.5) - 0.001;
  }

  /** Point de la glace où l'on voit une lumière. Le regard plie en y entrant : elle paraît plus près de nous qu'elle n'est. */
  private through(x: number, z: number, depth: number): Spot {
    const eye = this.camera.position;
    const [dx, dz] = [eye.x - x, eye.z - z];
    const dist = Math.hypot(dx, dz);
    let s = 0;
    if (depth > 0) for (let k = 0; k < 3; k++) s = depth / Math.sqrt(1.716 * (1 + (eye.y / (dist - s)) ** 2) - 1);
    return [x + (dx / dist) * s, z + (dz / dist) * s];
  }

  /** Place dans l'image d'un point du lac, vu à la distance de repos et ramené à un mètre de l'œil : vers la droite, puis vers le bas. */
  private show([x, z]: Spot, { facing, height, rest }: View): Spot {
    const k = 1 / Math.max(0.1, rest - x * Math.sin(facing) - z * Math.cos(facing));
    return [(x * Math.cos(facing) - z * Math.sin(facing)) * k, height * k];
  }

  /** L'inverse : où mettre une lumière, à cette profondeur, pour la voir à cette place dans l'image. */
  private under([u, v]: Spot, depth: number, { facing, height, rest }: View): Spot {
    const [along, across] = [rest - height / v, (u * height) / v];
    const at: Spot = [along * Math.sin(facing) + across * Math.cos(facing), along * Math.cos(facing) - across * Math.sin(facing)];
    let [x, z] = at;
    for (let k = 0; k < 3 && depth; k++) {
      const seen = this.through(x, z, depth);
      [x, z] = [x + at[0] - seen[0], z + at[1] - seen[1]];
    }
    return [x, z];
  }

  /** Où on la voit, et avec quel éclat. */
  private shine(l: Light, since: number, view: View) {
    const [a, b, c] = l.dice;
    l.seen = this.through(l.x, l.z, l.depth);
    l.shown = this.show(l.seen, view);
    // Elle respire, chacune à son rythme.
    l.glow = (0.8 + 0.4 * c) * (1 + 0.12 * Math.sin(this.clock * (0.7 + 0.5 * b) + c * 9) + 0.05 * Math.sin(this.clock * 1.7 + a * 9));
    l.glow *= ease(l.on) * (1 + 1.6 * l.on * (1 - l.on)) * (1 + 1.2 * l.read) * (1 + 1.5 * l.fresh);
    // Les premières se voient de loin. Nombreuses, ou serrées dans un écran étroit, elles brillent un peu moins.
    l.glow *= (view.tall ? 0.84 : 1) * (1 + 0.4 * ease((7 - this.crowd) / 3)) * (1 - 0.28 * ease((this.crowd - 10) / 60));
    // Elles s'effacent devant celle qu'on lit, et devant celle qui arrive.
    l.glow *= 1 - 0.7 * this.hush * (1 - l.read) * (1 - l.fresh);
    // Pendant sa chute, un vœu éclaire la glace de plus en plus.
    if (since < 0) l.glow *= Math.min(1, 0.09 / (l.depth ** 2 + 0.06));
  }

  draw(r: T.WebGLRenderer, depth: T.Texture, w: number, h: number) {
    const u = this.uniforms;
    const t = this.fall?.t ?? 9;
    // Le tout premier tracé se fait à blanc : la puce prépare les trois dessins, et le premier vœu n'hésitera pas.
    const blank = !this.ready;
    this.ready = true;
    let n = 0;
    for (const l of this.lights) {
      if (l.glow < 0.004) continue;
      this.at.setXYZW(n, l.x, l.z, l.depth, l.glow);
      this.look.setXYZW(n, ...l.seen, ...this.tint(l));
      this.read.setX(n++, l.read);
    }
    if (!n && !blank) return;
    this.lake.geometry.instanceCount = Math.max(1, n);
    this.at.needsUpdate = this.look.needsUpdate = this.read.needsUpdate = true;
    this.ember.visible = blank || t < DROP.time + 0.35;
    this.ring.visible = blank || (t > DROP.time && t < DROP.time + 3.4);
    u.uT.value = t;
    u.uClock.value = this.clock;
    u.uTall.value = w < h ? 1 : 0;
    u.uCam.value.multiplyMatrices(this.camera.projectionMatrix, this.camera.matrixWorldInverse);
    u.uDepth.value = depth;
    u.uSize.value.set(w, h);
    u.uPx.value = (2 * Math.tan((this.camera.fov * Math.PI) / 360)) / h;
    r.setRenderTarget(null);
    r.render(this.scene, this.flat);
  }

  /** Le vœu sous le doigt, jamais un de ceux que cachent le sapin ou l'îlot. reach : à combien de pixels on le cherche. */
  pick(x: number, y: number, reach = this.finger.matches ? 36 : 26): Wish | null {
    if (!this.awake || get('outil')) return null;
    const rect = this.canvas.getBoundingClientRect();
    const p = new T.Vector3();
    let best: Wish | null = null;
    for (const l of this.lights) {
      if (l.on < 0.5 || l.depth < 0) continue;
      p.set(l.seen[0], 0, l.seen[1]).project(this.camera);
      const d = Math.hypot(rect.left + (p.x * 0.5 + 0.5) * rect.width - x, rect.top + (0.5 - p.y * 0.5) * rect.height - y);
      if (d < reach && Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && p.z < 1 && !this.behind(l)) [best, reach] = [l.wish, d];
    }
    return best;
  }

  /** Où dérive un vœu : de l'autre côté, son étoile part de là. */
  place(id: string): [number, number] | null {
    const l = this.lights.find((x) => x.wish.id === id);
    return l && !isNaN(l.base[0]) ? [l.x, l.z] : null;
  }

  /** Le regard rencontre-t-il la neige de l'îlot ou les branches avant d'atteindre cette lumière ? */
  private behind(l: Light) {
    const eye = this.camera.position;
    for (let t = 0; t < 1; t += 0.02) {
      const [x, y, z] = [lerp(eye.x, l.seen[0], t), eye.y * (1 - t), lerp(eye.z, l.seen[1], t)];
      const r = Math.hypot(x, z);
      if (r < NEAR && (y < ground(x, z) || (y > 0.15 && r < 0.94 * BROAD * (1 - y / TALL)))) return true;
    }
    return false;
  }

  /** La souris passe sur une lumière : le curseur le dit, et elle s'avive un peu. */
  private hover() {
    const over = this.mouse && this.pick(...this.mouse);
    if (over === this.over) return;
    this.over = over;
    this.canvas.style.cursor = over ? 'pointer' : '';
  }
}
