// Simulación de fluido: port a WebGL2 de PavelDoGreat/WebGL-Fluid-Simulation (MIT,
// ver THIRD_PARTY_NOTICES.md). Cambios respecto al original:
//  - sin ratón, sin colores aleatorios, sin bloom, sin sunrays, sin promoción ni analítica;
//  - la tinta se guarda PREMULTIPLICADA por densidad en OKLab: dyeA = (L·d, a·d, b·d, d) y
//    dyeC = (croma·d). Advectar y sumar cantidades premultiplicadas = media ponderada en OKLab,
//    así que varias personas se mezclan en vez de saturar a blanco;
//  - la densidad se limita (renormalizando, sin cambiar la mezcla);
//  - en modo arcoíris la tinta tiende poco a poco hacia una capa de influencia que cubre todo.

import { program, doubleFbo, fbo, blit, bindTex, type DoubleFBO, type FBO, type Program } from './gl';
import { PEOPLE_GLSL, MAX_PEOPLE } from './glsl';

const NB_VS = `#version 300 es
precision highp float;
in vec2 aPos;
out vec2 vUv, vL, vR, vT, vB;
uniform vec2 texelSize;
void main(){
  vUv = aPos*0.5+0.5;
  vL = vUv - vec2(texelSize.x, 0.); vR = vUv + vec2(texelSize.x, 0.);
  vT = vUv + vec2(0., texelSize.y); vB = vUv - vec2(0., texelSize.y);
  gl_Position = vec4(aPos, 0., 1.);
}`;
const H = `#version 300 es
precision highp float;
precision highp sampler2D;
in vec2 vUv, vL, vR, vT, vB;
out vec4 o;
`;

const CURL = H + `uniform sampler2D uVelocity;
void main(){
  float L = texture(uVelocity, vL).y, R = texture(uVelocity, vR).y;
  float T = texture(uVelocity, vT).x, B = texture(uVelocity, vB).x;
  o = vec4(0.5*(R - L - T + B), 0., 0., 1.);
}`;
const VORTICITY = H + `uniform sampler2D uVelocity, uCurl; uniform float curl, dt;
void main(){
  float L = texture(uCurl, vL).x, R = texture(uCurl, vR).x, T = texture(uCurl, vT).x, B = texture(uCurl, vB).x;
  float C = texture(uCurl, vUv).x;
  vec2 force = 0.5*vec2(abs(T) - abs(B), abs(R) - abs(L));
  force /= length(force) + 0.0001;
  force *= curl*C; force.y *= -1.;
  vec2 v = texture(uVelocity, vUv).xy + force*dt;
  o = vec4(clamp(v, -1000., 1000.), 0., 1.);
}`;
const DIVERGENCE = H + `uniform sampler2D uVelocity;
void main(){
  float L = texture(uVelocity, vL).x, R = texture(uVelocity, vR).x;
  float T = texture(uVelocity, vT).y, B = texture(uVelocity, vB).y;
  vec2 C = texture(uVelocity, vUv).xy;
  if (vL.x < 0.) L = -C.x; if (vR.x > 1.) R = -C.x; if (vT.y > 1.) T = -C.y; if (vB.y < 0.) B = -C.y;
  o = vec4(0.5*(R - L + T - B), 0., 0., 1.);
}`;
const CLEAR = H + `uniform sampler2D uTexture; uniform float value;
void main(){ o = value*texture(uTexture, vUv); }`;
const PRESSURE = H + `uniform sampler2D uPressure, uDivergence;
void main(){
  float L = texture(uPressure, vL).x, R = texture(uPressure, vR).x, T = texture(uPressure, vT).x, B = texture(uPressure, vB).x;
  float div = texture(uDivergence, vUv).x;
  o = vec4((L + R + B + T - div)*0.25, 0., 0., 1.);
}`;
const GRADIENT = H + `uniform sampler2D uPressure, uVelocity;
void main(){
  float L = texture(uPressure, vL).x, R = texture(uPressure, vR).x, T = texture(uPressure, vT).x, B = texture(uPressure, vB).x;
  vec2 v = texture(uVelocity, vUv).xy - vec2(R - L, T - B);
  o = vec4(v, 0., 1.);
}`;
const ADVECT = H + `uniform sampler2D uVelocity, uSource; uniform vec2 texelSize; uniform float dt, dissipation;
void main(){
  vec2 coord = vUv - dt*texture(uVelocity, vUv).xy*texelSize;
  o = texture(uSource, coord) / (1. + dissipation*dt);
}`;
// Impulso de velocidad (igual que el splat original).
const SPLAT_VEL = H + `uniform sampler2D uTarget; uniform float aspectRatio, radius; uniform vec2 point; uniform vec3 color;
void main(){
  vec2 p = vUv - point; p.x *= aspectRatio;
  o = vec4(texture(uTarget, vUv).xyz + exp(-dot(p,p)/radius)*color, 1.);
}`;
// Tinta premultiplicada. uInkA = (L, a, b, 1)·cantidad; uInkC = croma·cantidad.
// Se calcula la densidad nueva con dyeA (aún sin escribir) para escalar A y C igual.
const SPLAT_INK = H + `uniform sampler2D uA, uC; uniform float aspectRatio, radius, dmax; uniform vec2 point;
uniform vec4 uInkA; uniform float uInkC; uniform int uWriteC;
void main(){
  vec2 p = vUv - point; p.x *= aspectRatio;
  float g = exp(-dot(p,p)/radius);
  vec4 A = texture(uA, vUv) + g*uInkA;
  float s = A.a > dmax ? dmax/A.a : 1.;
  if (uWriteC == 1) o = vec4((texture(uC, vUv).r + g*uInkC)*s, 0., 0., 1.);
  else o = A*s;
}`;
// Modo arcoíris: la tinta tiende hacia la capa de influencia (nunca hay negro).
const RELAX = H + PEOPLE_GLSL + `uniform sampler2D uA, uC; uniform float k; uniform int uWriteC;
void main(){
  vec4 m = influence(vUv);
  if (uWriteC == 1) o = vec4(mix(texture(uC, vUv).r, m.w, k), 0., 0., 1.);
  else o = mix(texture(uA, vUv), vec4(m.xyz, 1.), k);
}`;

export interface FluidParams {
  curl: number;
  pressure: number;
  pressureIterations: number;
  velocityDissipation: number;
  densityDissipation: number;
}

export class Fluid {
  velocity!: DoubleFBO;
  dyeA!: DoubleFBO;
  dyeC!: DoubleFBO;
  private divergence!: FBO;
  private curlFbo!: FBO;
  private pressure!: DoubleFBO;
  private p: Record<string, Program> = {};
  aspect = 1;

  constructor(private gl: WebGL2RenderingContext, public simRes = 128, public dyeRes = 512) {
    const ext = gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float');
    if (!ext) throw new Error('Este navegador no puede renderizar a texturas de coma flotante.');
    gl.getExtension('OES_texture_float_linear');
    const mk = (fs: string) => program(gl, fs, NB_VS);
    this.p = {
      curl: mk(CURL), vorticity: mk(VORTICITY), divergence: mk(DIVERGENCE), clear: mk(CLEAR),
      pressure: mk(PRESSURE), gradient: mk(GRADIENT), advect: mk(ADVECT), splatVel: mk(SPLAT_VEL),
      splatInk: mk(SPLAT_INK), relax: mk(RELAX),
    };
  }

  resize(width: number, height: number) {
    const gl = this.gl;
    this.aspect = width / height;
    const sim = this.res(this.simRes), dye = this.res(this.dyeRes);
    const HF = gl.HALF_FLOAT;
    this.velocity = doubleFbo(gl, sim.w, sim.h, gl.RG16F, gl.RG, HF);
    this.divergence = fbo(gl, sim.w, sim.h, gl.R16F, gl.RED, HF);
    this.curlFbo = fbo(gl, sim.w, sim.h, gl.R16F, gl.RED, HF);
    this.pressure = doubleFbo(gl, sim.w, sim.h, gl.R16F, gl.RED, HF);
    this.dyeA = doubleFbo(gl, dye.w, dye.h, gl.RGBA16F, gl.RGBA, HF);
    this.dyeC = doubleFbo(gl, dye.w, dye.h, gl.R16F, gl.RED, HF);
  }

  private res(r: number) {
    const a = this.aspect < 1 ? 1 / this.aspect : this.aspect;
    const min = Math.round(r), max = Math.round(r * a);
    return this.aspect > 1 ? { w: max, h: min } : { w: min, h: max };
  }

  clearDye() {
    const gl = this.gl;
    for (const f of [this.dyeA.read, this.dyeA.write, this.dyeC.read, this.dyeC.write]) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, f.fbo);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
    }
  }

  step(dt: number, P: FluidParams) {
    const gl = this.gl, v = this.velocity, ts = [1 / v.read.w, 1 / v.read.h] as const;
    gl.disable(gl.BLEND);
    let q = this.p.curl; gl.useProgram(q.p);
    gl.uniform2f(q.u.texelSize, ...ts); bindTex(gl, 0, v.read.tex, q.u.uVelocity); blit(gl, this.curlFbo);

    q = this.p.vorticity; gl.useProgram(q.p);
    gl.uniform2f(q.u.texelSize, ...ts); bindTex(gl, 0, v.read.tex, q.u.uVelocity); bindTex(gl, 1, this.curlFbo.tex, q.u.uCurl);
    gl.uniform1f(q.u.curl, P.curl); gl.uniform1f(q.u.dt, dt); blit(gl, v.write); v.swap();

    q = this.p.divergence; gl.useProgram(q.p);
    gl.uniform2f(q.u.texelSize, ...ts); bindTex(gl, 0, v.read.tex, q.u.uVelocity); blit(gl, this.divergence);

    q = this.p.clear; gl.useProgram(q.p);
    gl.uniform2f(q.u.texelSize, ...ts); bindTex(gl, 0, this.pressure.read.tex, q.u.uTexture); gl.uniform1f(q.u.value, P.pressure);
    blit(gl, this.pressure.write); this.pressure.swap();

    q = this.p.pressure; gl.useProgram(q.p);
    gl.uniform2f(q.u.texelSize, ...ts); bindTex(gl, 0, this.divergence.tex, q.u.uDivergence);
    for (let i = 0; i < P.pressureIterations; i++) {
      bindTex(gl, 1, this.pressure.read.tex, q.u.uPressure); blit(gl, this.pressure.write); this.pressure.swap();
    }

    q = this.p.gradient; gl.useProgram(q.p);
    gl.uniform2f(q.u.texelSize, ...ts); bindTex(gl, 0, this.pressure.read.tex, q.u.uPressure); bindTex(gl, 1, v.read.tex, q.u.uVelocity);
    blit(gl, v.write); v.swap();

    q = this.p.advect; gl.useProgram(q.p);
    gl.uniform2f(q.u.texelSize, ...ts); gl.uniform1f(q.u.dt, dt);
    bindTex(gl, 0, v.read.tex, q.u.uVelocity); bindTex(gl, 1, v.read.tex, q.u.uSource);
    gl.uniform1f(q.u.dissipation, P.velocityDissipation); blit(gl, v.write); v.swap();

    gl.uniform1f(q.u.dissipation, P.densityDissipation);
    for (const d of [this.dyeA, this.dyeC]) {
      bindTex(gl, 0, v.read.tex, q.u.uVelocity); bindTex(gl, 1, d.read.tex, q.u.uSource); blit(gl, d.write); d.swap();
    }
  }

  /** Empuja el fluido: (x, y) en uv GL, (dx, dy) en unidades de la simulación. */
  splatVelocity(x: number, y: number, dx: number, dy: number, radius: number) {
    const gl = this.gl, q = this.p.splatVel; gl.useProgram(q.p);
    gl.uniform2f(q.u.texelSize, 1 / this.velocity.read.w, 1 / this.velocity.read.h);
    bindTex(gl, 0, this.velocity.read.tex, q.u.uTarget);
    gl.uniform1f(q.u.aspectRatio, this.aspect); gl.uniform2f(q.u.point, x, y);
    gl.uniform3f(q.u.color, dx, dy, 0); gl.uniform1f(q.u.radius, this.radius(radius));
    blit(gl, this.velocity.write); this.velocity.swap();
  }

  /** Añade tinta premultiplicada: lab = (L, a, b) OKLab, croma C, cantidad `amount`. */
  splatInk(x: number, y: number, lab: [number, number, number], C: number, amount: number, radius: number, dmax = 1.25) {
    const gl = this.gl, q = this.p.splatInk; gl.useProgram(q.p);
    gl.uniform2f(q.u.texelSize, 1 / this.dyeA.read.w, 1 / this.dyeA.read.h);
    gl.uniform1f(q.u.aspectRatio, this.aspect); gl.uniform2f(q.u.point, x, y);
    gl.uniform1f(q.u.radius, this.radius(radius)); gl.uniform1f(q.u.dmax, dmax);
    gl.uniform4f(q.u.uInkA, lab[0] * amount, lab[1] * amount, lab[2] * amount, amount);
    gl.uniform1f(q.u.uInkC, C * amount);
    bindTex(gl, 0, this.dyeA.read.tex, q.u.uA); bindTex(gl, 1, this.dyeC.read.tex, q.u.uC);
    gl.uniform1i(q.u.uWriteC, 1); blit(gl, this.dyeC.write);
    gl.uniform1i(q.u.uWriteC, 0); blit(gl, this.dyeA.write);
    this.dyeA.swap(); this.dyeC.swap();
  }

  /** Modo arcoíris: acerca la tinta a la capa de influencia. */
  relax(k: number, people: Float32Array, ink: Float32Array, count: number, time: number, pal: Float32Array, palN: number) {
    const gl = this.gl, q = this.p.relax; gl.useProgram(q.p);
    gl.uniform2f(q.u.texelSize, 1 / this.dyeA.read.w, 1 / this.dyeA.read.h);
    gl.uniform4fv(q.u.uPeople, people); gl.uniform4fv(q.u.uInk, ink); gl.uniform1i(q.u.uCount, Math.min(count, MAX_PEOPLE));
    gl.uniform1f(q.u.uAspect, this.aspect); gl.uniform1f(q.u.uTime, time); gl.uniform1f(q.u.k, k);
    gl.uniform3fv(q.u.uPal, pal); gl.uniform1i(q.u.uPalN, palN);
    bindTex(gl, 0, this.dyeA.read.tex, q.u.uA); bindTex(gl, 1, this.dyeC.read.tex, q.u.uC);
    gl.uniform1i(q.u.uWriteC, 1); blit(gl, this.dyeC.write);
    gl.uniform1i(q.u.uWriteC, 0); blit(gl, this.dyeA.write);
    this.dyeA.swap(); this.dyeC.swap();
  }

  // r en fracción de la ALTURA de pantalla (el shader corrige x por el aspecto).
  private radius(r: number) {
    return r * r;
  }
}
