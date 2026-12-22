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

/** Volume qui contient l'arbre et ses lumières. */
export const BOX = { lo: [-1.5, -0.1, -1.5] as const, size: [3, 3.2, 3] as const };

export const VERTEX_COMMON = /* glsl */ `
precision highp float;
precision highp int;
uniform mat4 uVP;
uniform vec3 uEye;      // œil, déjà retourné pour le reflet
uniform float uMir;     // 1 : le vrai monde ; -1 : sous la glace
uniform vec2 uJ2;       // petit décalage tiré à chaque passe, pour les flous
vec3 octD(vec2 e){ vec3 v=vec3(e.x,1.-abs(e.x)-abs(e.y),e.y);
  if(v.y<0.) v.xz=(1.-abs(v.zx))*vec2(v.x<0.?-1.:1.,v.z<0.?-1.:1.); return normalize(v); }
/** Place un point du monde à l'écran. Sous la glace, l'image ondule et se floute avec la hauteur. */
vec4 place(vec3 w){
  if(uMir<0.){ float h=max(w.y,0.); w.xz+=uJ2*5.*h; w.x+=.010*sin(w.y*23.)*h*.5; }
  return uVP*vec4(w.x,w.y*uMir,w.z,1.);
}
`;

export const LIGHT = /* glsl */ `
uniform highp sampler3D uL;    // lumière chaude des ampoules : intensité et direction
uniform vec3 uJ3;              // décalage d'une demi-cellule, tiré à chaque passe : lisse la trame
uniform highp sampler2D uSh;   // ombres de la lune
uniform mat4 uM;
uniform vec3 uMoonL,uMoonC,uAmb,uWarm;
uniform float uK;
const vec3 BLO=vec3(-1.5,-.1,-1.5), BSZ=vec3(3.,3.2,3.);
float moonVis(vec3 P,vec2 j){ vec4 h=uM*vec4(P,1.); vec3 c=h.xyz*.5+.5;
  if(c.x<0.||c.x>1.||c.y<0.||c.y>1.) return 1.; return textureLod(uSh,c.xy+j,0.).r+.0016<c.z?0.:1.; }
vec4 warmAt(vec3 P){ return textureLod(uL,(P-BLO)/BSZ+uJ3,0.); }
`;

export const FRAGMENT_HEAD = /* glsl */ `
precision highp float;
precision highp int;
layout(location=0) out vec4 oS;   // lumière froide
layout(location=1) out vec4 oG;   // lumière chaude, et sa part de reflet
uniform float uMir;
uniform vec2 uJ2;
uniform vec3 uEye;
const vec3 LUM=vec3(.3,.6,.1);
void put(vec3 cold,vec3 hot){ oS=vec4(cold,1.); oG=vec4(hot,uMir<0.?dot(hot,LUM):0.); }
`;
