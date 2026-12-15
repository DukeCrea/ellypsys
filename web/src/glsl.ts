// Fragmentos GLSL compartidos: color (OKLab) e influencia de las personas.

// 16 visitantes más las estrellas que todavía se están apagando durante un relevo.
export const MAX_PEOPLE = 32;

export const COLOR_GLSL = `
vec3 srgbToLinear(vec3 c){ return mix(c/12.92, pow((c+0.055)/1.055, vec3(2.4)), step(0.04045, c)); }
vec3 linearToSrgb(vec3 c){ c = clamp(c, 0., 1.); return mix(c*12.92, 1.055*pow(c, vec3(1./2.4))-0.055, step(0.0031308, c)); }
vec3 linearToOklab(vec3 c){
  float l = 0.4122214708*c.r + 0.5363325363*c.g + 0.0514459929*c.b;
  float m = 0.2119034982*c.r + 0.6806995451*c.g + 0.1073969566*c.b;
  float s = 0.0883024619*c.r + 0.2817188376*c.g + 0.6299787005*c.b;
  l = pow(max(l,0.), 1./3.); m = pow(max(m,0.), 1./3.); s = pow(max(s,0.), 1./3.);
  return vec3(0.2104542553*l + 0.7936177850*m - 0.0040720468*s,
              1.9779984951*l - 2.4285922050*m + 0.4505937099*s,
              0.0259040371*l + 0.7827717662*m - 0.8086757660*s);
}
vec3 oklabToLinear(vec3 c){
  float l = c.x + 0.3963377774*c.y + 0.2158037573*c.z;
  float m = c.x - 0.1055613458*c.y - 0.0638541728*c.z;
  float s = c.x - 0.0894841775*c.y - 1.2914855480*c.z;
  l = l*l*l; m = m*m*m; s = s*s*s;
  return vec3( 4.0767416621*l - 3.3077115913*m + 0.2309699292*s,
              -1.2684380046*l + 2.6097574011*m - 0.3413193965*s,
              -0.0041960863*l - 0.7034186147*m + 1.7076147010*s);
}
bool inGamut(vec3 lin){ return all(greaterThanEqual(lin, vec3(-0.001))) && all(lessThanEqual(lin, vec3(1.001))); }
// Limita a la gama sRGB reduciendo el croma (conserva L y tono).
vec3 oklabToSrgbClamped(vec3 lab){
  lab.x = clamp(lab.x, 0., 1.);
  vec3 lin = oklabToLinear(lab);
  if (!inGamut(lin)) {
    float lo = 0., hi = 1.;
    for (int i = 0; i < 7; i++) {
      float mid = 0.5*(lo+hi);
      if (inGamut(oklabToLinear(vec3(lab.x, lab.yz*mid)))) lo = mid; else hi = mid;
    }
    lin = oklabToLinear(vec3(lab.x, lab.yz*lo));
  }
  return linearToSrgb(lin);
}
// Mezcla premultiplicada (L·d, a·d, b·d, d) + croma·d → color OKLab con compensación de croma:
// el tono sale de la media de (a,b) y el croma se acerca a la media de los cromas, para que
// dos colores casi opuestos no pasen por gris.
vec3 resolveInk(vec4 A, float Cd, float comp){
  float d = max(A.a, 1e-4);
  vec3 lab = A.rgb / d;
  float Cm = Cd / d;
  float c = length(lab.yz);
  float target = mix(c, max(c, Cm), comp);
  if (c > 1e-4) lab.yz *= target / c;
  return lab;
}
`;

// Influencia por cercanía (modo arcoíris) y arcoíris en reposo.
export const PEOPLE_GLSL = `
uniform vec4 uPeople[${MAX_PEOPLE}];   // x, y (uv GL), radio, alfa
uniform vec4 uInk[${MAX_PEOPLE}];      // L, a, b, croma (OKLab)
uniform int uCount;
uniform float uAspect;
uniform float uTime;

uniform vec3 uPal[12];   // paleta de la obra (OKLab)
uniform int uPalN;
// En reposo: degradado lento que recorre SOLO los colores de la paleta de la obra.
vec3 restingRainbow(vec2 uv){
  float f = uv.x*0.55 + uv.y*0.22 + uTime*0.025 + 0.1*sin(uv.y*3.1 + uTime*0.21);
  if (uPalN < 2) {
    float h = 6.2831853*f;
    return vec3(0.76, 0.135*cos(h), 0.135*sin(h));
  }
  float n = float(uPalN);
  float x = fract(f)*n;
  int i = int(floor(x));
  int j = i + 1 >= uPalN ? 0 : i + 1;
  return mix(uPal[i], uPal[j], smoothstep(0., 1., fract(x)));
}
// Devuelve (L, a, b) y en w el croma medio, ya mezclados por cercanía en OKLab.
vec4 influence(vec2 uv){
  vec3 rb = restingRainbow(uv);
  float wr = 0.0006;
  vec4 acc = vec4(rb, length(rb.yz)) * wr;
  float ws = wr;
  for (int i = 0; i < ${MAX_PEOPLE}; i++) {
    if (i >= uCount) break;
    vec4 P = uPeople[i];
    vec2 d = uv - P.xy; d.x *= uAspect;
    float q = dot(d, d) / (P.z*P.z);
    float w = P.w / pow(q + 0.35, 1.6);
    acc += uInk[i] * w; ws += w;
  }
  vec4 m = acc / ws;
  float c = length(m.yz);
  if (c > 1e-4) m.yz *= mix(c, max(c, m.w), 0.85) / c;
  return m;
}
`;
