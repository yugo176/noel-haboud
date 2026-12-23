// Morceaux de shaders partagés par tous les objets de la scène.

export const NOISE = /* glsl */ `
float h1(vec3 p){ p=fract(p*vec3(.1031,.1030,.0973)); p+=dot(p,p.yxz+33.33); return fract((p.x+p.y)*p.z); }
float n3(vec3 p){ vec3 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(mix(h1(i),h1(i+vec3(1,0,0)),f.x),mix(h1(i+vec3(0,1,0)),h1(i+vec3(1,1,0)),f.x),f.y),
             mix(mix(h1(i+vec3(0,0,1)),h1(i+vec3(1,0,1)),f.x),mix(h1(i+vec3(0,1,1)),h1(i+vec3(1,1,1)),f.x),f.y),f.z); }
float h2(vec2 p){ p=fract(p*vec2(.1031,.1030)); p+=dot(p,p.yx+33.33); return fract((p.x+p.y)*p.x); }
float n2(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h2(i),h2(i+vec2(1,0)),f.x),mix(h2(i+vec2(0,1)),h2(i+vec2(1,1)),f.x),f.y); }
float fb(vec2 p){ return .5*n2(p)+.27*n2(p*2.1+3.)+.15*n2(p*4.3+7.)+.08*n2(p*8.7); }
`;

/** Le front de lumière monte en spirale, comme la guirlande : il est en avance d'un côté du sapin, en retard de l'autre. */
export const SPIRAL = /* glsl */ `
float twist(vec3 p,vec3 eye){ vec2 f=normalize(eye.xz); return .11*asin(clamp(dot(p.xz,vec2(f.y,-f.x))/(.98*max(.12,1.-abs(p.y)/2.75)),-1.,1.)); }
`;

/** Volume qui contient l'arbre et ses lumières. */
export const BOX = { lo: [-1.5, -0.1, -1.5] as const, size: [3, 3.2, 3] as const };

export const VERTEX_COMMON = /* glsl */ `
precision highp float;
precision highp int;
uniform mat4 uVP;
uniform vec3 uEye;      // œil, déjà retourné pour le reflet
uniform float uMir;     // 1 : au-dessus de la glace ; -1 : en dessous
uniform float uThrough; // 0 : la glace réfléchit ; 1 : on voit l'autre monde au travers
uniform float uSide;    // 0 : côté lac ; 1 : l'autre côté
uniform float uOpen;    // pendant la traversée, la glace s'efface : on voit l'autre monde tel qu'il est
uniform vec2 uJ2;       // petit décalage tiré à chaque passe, pour les flous
/** Part de reflet : 0 au-dessus de la glace, 1 en dessous. */
float below(){ return uMir<0.?1.-uOpen:0.; }
vec3 octD(vec2 e){ vec3 v=vec3(e.x,1.-abs(e.x)-abs(e.y),e.y);
  if(v.y<0.) v.xz=(1.-abs(v.zx))*vec2(v.x<0.?-1.:1.,v.z<0.?-1.:1.); return normalize(v); }
out float vIce;
invariant gl_Position;
/** Place un point du monde à l'écran. Sous la glace, l'image ondule et s'étire vers le bas, de plus en plus avec la hauteur. */
vec4 place(vec3 w){
  vIce=1.;
  if(uMir<0.){ float h=max(w.y,0.),k=below();
    // Plus on regarde la glace de biais, mieux elle réfléchit.
    vec3 d=vec3(uEye.x-w.x,-uEye.y+w.y,uEye.z-w.z); vIce=mix(1.,uThrough>.5?exp(-h*.40):.04+.96*pow(1.-clamp(d.y/length(d),0.,1.),5.),k);
    w.x+=.005*sin(w.y*23.)*h*k; w.xz+=uJ2*1.7*h*k; w.y*=1.+uJ2.y*abs(uJ2.y)*5400.*k; }
  return uVP*vec4(w.x,w.y*uMir,w.z,1.);
}
`;

export const LIGHT = /* glsl */ `
uniform highp sampler3D uL;    // lumière chaude des ampoules : intensité et direction
uniform vec3 uJ3;              // décalage d'une demi-cellule, tiré à chaque passe : lisse la trame
uniform highp sampler2D uSh;   // ombres de la lune
uniform mat4 uM;
uniform vec3 uMoonL,uMoonC,uAmb,uWarm;
uniform float uK,uMix;
uniform highp sampler3D uHue;   // couleur des ampoules voisines, quand elles sont mélangées
const vec3 BLO=vec3(-1.5,-.1,-1.5), BSZ=vec3(3.,3.2,3.);
float moonVis(vec3 P,vec2 j){ vec4 h=uM*vec4(P,1.); vec3 c=h.xyz*.5+.5;
  if(c.x<0.||c.x>1.||c.y<0.||c.y>1.) return 1.; return textureLod(uSh,c.xy+j,0.).r+.0016<min(c.z,1.)?0.:1.; }
/** Lumière des ampoules. En bas, l'arbre est plus large et les ampoules plus espacées : on compense. */
vec4 warmAt(vec3 P){ vec4 l=textureLod(uL,(P-BLO)/BSZ+uJ3,0.)*mix(1.75,.92,smoothstep(.0,1.7,P.y))*mix(1.,.80,smoothstep(1.8,2.6,P.y));
  // De l'autre côté, la glace dorée renvoie la lumière sous les branches basses.
  if(uSide>.5&&uMir>0.){ float b=150.*(1.-uOpen)*exp(-max(P.y,0.)*2.9-dot(P.xz,P.xz)*.60); l+=vec4(b,0.,-b*.85,0.); } return l; }
/** Couleur de cette lumière, comparée au blanc chaud. */
vec3 toneAt(vec3 P){ return uMix>0.?textureLod(uHue,(P-BLO)/BSZ,0.).rgb*9.:vec3(1.); }
`;

export const FRAGMENT_HEAD = /* glsl */ `
precision highp float;
precision highp int;
precision highp sampler2D; // sinon, un téléphone lit la profondeur à 50 centimètres près
layout(location=0) out vec4 oS;   // lumière froide
layout(location=1) out vec4 oG;   // lumière chaude, et sa part de reflet
uniform float uMir,uThrough,uSide,uOpen;
uniform float uWorld;            // le monde dessiné ici : 0, la nuit de neige ; 1, l'autre côté ; entre les deux, le passage de l'un à l'autre
uniform vec2 uJ2;
uniform vec3 uEye;
in float vIce;
const vec3 LUM=vec3(.3,.6,.1);
float below(){ return uMir<0.?1.-uOpen:0.; }
/** Écrit la lumière froide et la lumière chaude. Sous la glace, la chaude est marquée pour pouvoir s'allumer à part. */
void put(vec3 cold,vec3 hot){ if(uMir<0.){ cold=mix(cold,uThrough>.5?mix(vec3(dot(cold,LUM)),cold,.52)*vec3(vIce*vIce,vIce*1.03,sqrt(vIce)*1.02):cold*vIce*1.15,below()); hot*=mix(1.,1.55+vIce,below()); } oS=vec4(cold,1.); oG=vec4(hot,uMir<0.?dot(hot,LUM):0.); }
/** Surface éclairée à la fois par le vrai sapin et par la lueur qui vient d'en dessous. */
void put2(vec3 cold,vec3 above,vec3 below){ oS=vec4(cold,1.); oG=vec4(above+below,dot(below,LUM)); }
/** Bruit d'écran : transforme une transparence en points, que l'accumulation fond ensemble. */
uniform float uFrame;
float dither(){ return fract(52.9829189*fract(dot(gl_FragCoord.xy,vec2(.06711056,.00583715)))+uFrame*.6180339887); }
`;
