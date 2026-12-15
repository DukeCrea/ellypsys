// Shader final a pantalla.
// Modo obra: port de SHOW_FS de Ch3225/flowing-starry-night (MIT): cada píxel retrocede a lo
// largo del campo de pinceladas y toma color del cuadro ORIGINAL, con dos fases que se funden
// (bucle sin saltos y sin emborronar).
// Las personas iluminan el cielo y animan zonas del paisaje según su posición.

import { LANDSCAPE_GLSL } from './landscape';
import { COLOR_GLSL, PEOPLE_GLSL, MAX_PEOPLE } from './glsl';

export const COMPOSITE_FS = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv;
out vec4 o;

uniform sampler2D uStars0, uStars1;
uniform ivec2 uSky;
uniform vec4 uStars[${MAX_PEOPLE}];
uniform sampler2D uImg0, uField0, uImg1, uField1;
uniform vec2 uTex0, uTex1, uFocus0, uFocus1;
uniform float uMix;
uniform vec2 uView;
uniform float uFlowT, uDir;
uniform vec2 uLen;
uniform sampler2D uDyeA, uDyeC;
uniform float uTint, uComp;
uniform int uMode;          // 0 obra · 1 arcoíris · 2 campo de pinceladas
uniform float uModeMix;     // fundido al cambiar de modo (1 = modo actual)
${COLOR_GLSL}
${PEOPLE_GLSL}
${LANDSCAPE_GLSL}

float h21(vec2 p){ vec3 p3 = fract(vec3(p.xyx)*0.1031); p3 += dot(p3, p3.yzx+33.33); return fract((p3.x+p3.y)*p3.z); }
float vnoise(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(h21(i),h21(i+vec2(1,0)),f.x), mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x), f.y); }

// Recorte tipo "cover" con punto de encuadre: sd en pantalla (y hacia abajo) → coordenadas del cuadro.
vec2 coverScale(vec2 tex){
  float As = uView.x/uView.y, Ai = tex.x/tex.y;
  return As > Ai ? vec2(1., Ai/As) : vec2(As/Ai, 1.);
}
vec2 toTex(vec2 sd, vec2 tex, vec2 focus){
  vec2 sc = coverScale(tex);
  vec2 c = clamp(focus, sc*0.5, 1.-sc*0.5);
  vec2 t = c + (sd-0.5)*sc;
  // En panorámico conservar luna y ventanas. Repartir el recorte sobre
  // el remolino central para mantener la proporción de la luna y las casas.
  if (sc.y < 1.) {
    float span = max(sc.y, 0.84);
    float top = clamp(0.91-span, 0., 1.-span);
    t.y = top + sd.y*sc.y + (span-sc.y)*smoothstep(0.17,0.94,sd.y);
  }
  return t;
}
vec2 fieldAt(sampler2D F, vec2 t){
  vec4 f = texture(F, t);
  return (f.xy*2.-1.) * uDir * mix(0.12, 1., f.z);
}
vec2 advect(sampler2D F, vec2 tex, vec2 t, float dist){
  vec2 st = vec2(dist/10.)/tex;
  for (int i = 0; i < 10; i++) t -= fieldAt(F, t)*st;
  return clamp(t, 0.5/tex, 1.-0.5/tex);
}
vec3 flowing(sampler2D I, sampler2D F, vec2 tex, vec2 t, float lenPx){
  float n = vnoise(t*vec2(tex.x/tex.y, 1.)*3.5);
  float ph = uFlowT + n*1.3;
  float p0 = fract(ph), p1 = fract(ph+0.5);
  vec3 c0 = texture(I, advect(F, tex, t, (p0-0.5)*lenPx)).rgb;
  vec3 c1 = texture(I, advect(F, tex, t, (p1-0.5)*lenPx)).rgb;
  return mix(c1, c0, smoothstep(0., 1., 1.-abs(2.*p0-1.)));
}
// Vista P: integral de convolución de línea (LIC) animada sobre el campo.
vec3 fieldView(sampler2D F, vec2 tex, vec2 t){
  float k = tex.x/1280.;                     // misma escala que el original (analizado a 1280 px)
  float acc = 0., ws = 0.;
  vec2 qf = t, qb = t, px = 1.8*k/tex;
  for (int i = 1; i <= 18; i++) {
    float s = float(i)/18., win = 0.5+0.5*cos(3.14159*s);
    qf += fieldAt(F, qf)*px; qb -= fieldAt(F, qb)*px;
    float kf = 0.5+0.5*cos(6.2831*( s*1.4 - uFlowT*1.6));
    float kb = 0.5+0.5*cos(6.2831*(-s*1.4 - uFlowT*1.6));
    acc += win*(kf*step(0.86, h21(floor(qf*tex/(2.4*k)))) + kb*step(0.86, h21(floor(qb*tex/(2.4*k)))));
    ws += win*(kf+kb);
  }
  float lic = clamp(acc/max(ws, 1e-3)*2.4, 0., 1.);
  vec4 f = texture(F, t);
  vec2 d = f.xy*2.-1.;
  float sp = f.z;
  // tono = dirección de la pincelada; brillo = líneas animadas; intensidad = claridad
  float h = atan(d.y, d.x);
  vec3 dirCol = oklabToSrgbClamped(vec3(0.72, 0.11*cos(h), 0.11*sin(h)));
  return mix(vec3(0.04,0.05,0.09), dirCol, lic*(0.35+0.65*sp)) + 0.05*sp;
}

vec3 tintPainting(vec3 col, vec4 A, float Cd){
  float d = A.a;
  if (d < 0.002) return col;
  vec3 ink = resolveInk(A, Cd, uComp);
  float w = (1. - exp(-2.2*d)) / (1. - exp(-2.2*1.3)) * uTint;   // caída suave, máx. = uTint
  vec3 p = linearToOklab(srgbToLinear(col));
  // Cambia el tono, no el relieve: L del cuadro, con un ajuste leve hacia la L de la persona
  // (más fuerte si el HEX es muy claro u oscuro, para que se reconozca).
  float lumAdj = 0.3 + 0.35*smoothstep(0.1, 0.35, abs(ink.x - 0.62));
  float L = p.x + (ink.x - p.x)*w*lumAdj;
  vec2 ab = mix(p.yz, ink.yz, w);
  return oklabToSrgbClamped(vec3(L, ab));
}

// En el cielo nocturno cada visitante es una pincelada de luz.
// El motivo gira por capas: núcleo estable, trazos exteriores en movimiento.
vec3 presencias(vec3 color, vec2 sd, int sky, sampler2D atlas){
  if (sky == 0) return tintPainting(color, texture(uDyeA, vUv), texture(uDyeC, vUv).r);
  for (int i = 0; i < ${MAX_PEOPLE}; ++i) {
    if (i >= uCount) break;
    vec4 s = uStars[i];
    float phase = s.w*2.39996;
    float y = sky == 1 ? mix(0.11, 0.54, s.y) : mix(0.08, 0.27, s.y);
    float size = s.z * (sky == 1 ? 1. : 0.62);
    float pulse = sin(uTime*1.65 + phase);
    vec2 p = (sd-vec2(s.x,y)) * vec2(uAspect,1.) / (size*(1.+0.045*pulse));
    float r = length(p);
    if (r >= 1.) continue;
    float a = phase + 0.13*uTime + r*r*(0.32*sin(uTime*1.1 + phase));
    vec2 q = mat2(cos(a),sin(a),-sin(a),cos(a))*p;
    vec2 uv = 0.5 + 0.495*q;
    uv.x = (uv.x + mod(s.w-1., 4.))*0.25;
    vec3 paint = texture(atlas,uv).rgb;
    float edge = 1.-smoothstep(0.45,0.96,r);
    vec3 lit = linearToOklab(srgbToLinear(paint));
    // Conservar los trazos de luz y poner el HEX en las franjas de pigmento.
    lit.yz = mix(lit.yz, uInk[i].yz, 0.48*smoothstep(0.10,0.52,r));
    lit.x += (0.10+0.023*pulse)*(1.-smoothstep(0.,0.64,r));
    vec3 star = oklabToSrgbClamped(lit);
    color = mix(color, star, edge*smoothstep(0.,1.,uPeople[i].w));
  }
  return color;
}

vec3 obra(vec2 sd){
  float light, motion;
  vec2 t0 = landscape(toTex(sd, uTex0, uFocus0), sd.x, light, motion);
  vec3 c = flowing(uImg0, uField0, uTex0, t0, uLen.x*uTex0.x/1280.*motion);
  c = litWindows(c, light);
  c = presencias(c, sd, uSky.x, uStars0);
  if (uMix > 0.001) {
    vec2 t1 = toTex(sd, uTex1, uFocus1);
    vec3 c1 = flowing(uImg1, uField1, uTex1, t1, uLen.y*uTex1.x/1280.);
    c1 = presencias(c1, sd, uSky.y, uStars1);
    c = mix(c, c1, smoothstep(0., 1., uMix));
  }
  return c;
}

vec3 arcoiris(){
  vec4 inf = influence(vUv);
  vec4 A = texture(uDyeA, vUv);
  vec3 lab = inf.xyz;
  if (A.a > 0.01) lab = mix(inf.xyz, resolveInk(A, texture(uDyeC, vUv).r, uComp), smoothstep(0.05, 0.6, A.a));
  // relieve suave de la tinta (como SHADING del original, pero sin oscurecer a negro)
  vec2 e = vec2(1.5/uView.x, 0.);
  float gx = texture(uDyeA, vUv+e.xy).x - texture(uDyeA, vUv-e.xy).x;
  float gy = texture(uDyeA, vUv+e.yx).x - texture(uDyeA, vUv-e.yx).x;
  lab.x = clamp(lab.x + (gx+gy)*1.5, 0.35, 0.95);
  return oklabToSrgbClamped(lab);
}

void main(){
  vec2 sd = vec2(vUv.x, 1.-vUv.y);
  vec3 col;
  if (uMode == 2) col = fieldView(uField0, uTex0, toTex(sd, uTex0, uFocus0));
  else if (uMode == 1) {
    col = arcoiris();
    if (uModeMix < 1.) col = mix(obra(sd), col, uModeMix);
  } else {
    col = obra(sd);
    if (uModeMix < 1.) col = mix(arcoiris(), col, uModeMix);
  }
  o = vec4(col, 1.);
}`;
