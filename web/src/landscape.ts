import type { Person } from './people';

// Viento a lo ancho de la pantalla. Los resortes vecinos transmiten la ráfaga
// y amortiguan los cambios de dirección. La tercera componente enciende las ventanas.
const SAMPLES = 48;
export class Landscape {
  readonly field = new Float32Array(SAMPLES * 3);
  private velocity = new Float32Array(SAMPLES * 3);
  private force = new Float32Array(SAMPLES * 3);

  update(visitors: Pick<Person, 'id' | 'x' | 'alpha' | 'vx' | 'vy' | 'jumped'>[], dt: number, time: number, intensity: number) {
    this.force.fill(0);
    for (const p of visitors) {
      const vx = p.jumped ? 0 : Math.tanh(p.vx * 4);
      const vy = p.jumped ? 0 : Math.tanh(p.vy * 4);
      const energy = Math.min(1, Math.hypot(vx, vy));
      for (let j = 0; j < SAMPLES; j++) {
        const d = j/(SAMPLES-1) - p.x;
        const w = Math.exp(-d*d/0.021) * p.alpha * intensity;
        const phase = time*2.7 + p.id*2.4 - d*16;
        this.force[3*j] += w * (1.45*vx + (0.32 + 0.55*energy)*Math.sin(phase));
        this.force[3*j+1] += w * (vy + (0.24 + 0.8*energy)*Math.cos(phase));
        this.force[3*j+2] += w * (0.9 + energy);
      }
    }
    const steps = Math.max(1, Math.ceil(dt * 120));
    const h = dt / steps;
    for (let step = 0; step < steps; step++) {
      for (let i = 0; i < this.field.length; i++) {
        const f = this.field[i];
        const adjacent = (this.field[i-3] ?? f) + (this.field[i+3] ?? f) - 2*f;
        const a = 125*(Math.tanh(this.force[i]) - f) + 360*adjacent - 15*this.velocity[i];
        this.velocity[i] += h*a;
      }
      for (let i = 0; i < this.field.length; i++) this.field[i] += h*this.velocity[i];
    }
  }
}

export const LANDSCAPE_GLSL = `
uniform vec3 uWind[${SAMPLES}];
vec3 windAt(float x) {
  float at = clamp(x, 0., 1.) * ${SAMPLES - 1}.;
  int i = min(int(at), ${SAMPLES - 2});
  return mix(uWind[i], uWind[i+1], at-float(i));
}

// Máscaras en coordenadas del lienzo. El campanario y los tejados permanecen firmes.
vec2 landscape(vec2 t, float screenX, out float light, out float motion) {
  vec3 gust = windAt(screenX);
  float x = t.x, y = t.y;
  float trunk = 1.-smoothstep(0.035+0.07*y*y, 0.10+0.12*y*y, abs(x-0.196-0.048*y*y));
  float bend = pow(max(0., 1.-y), 1.25);
  float tower = 1.-smoothstep(0.008, 0.029, abs(x-0.568));
  float ridge = 0.745-0.22*x+0.025*sin(16.*x);
  float hill = smoothstep(ridge-0.05, ridge+0.035, y) * (1.-smoothstep(0.755,0.81,y));
  float grove = smoothstep(0.69,0.77,y)*(1.-smoothstep(0.77,0.86,y))*smoothstep(0.58,0.67,x);
  float trees = max(hill,grove)*(1.-tower)*(1.-trunk);
  float sway = gust.x + 0.25*gust.y;
  vec3 cypress = windAt(screenX + (0.196-x)*max(1., (uTex0.x/uTex0.y)/uAspect));
  float lean = mix(sway, cypress.x + 0.25*cypress.y, 0.70);
  vec2 shift = vec2(0.052*bend*trunk*lean,0.);
  float bushes = (1.-smoothstep(0.07,0.16,x))*smoothstep(0.71,0.85,y);
  shift += bushes*vec2(0.016*sway,0.009*gust.y);
  shift += trees*vec2(0.016*sway, 0.012*gust.y + 0.004*sway*sin(48.*x + y*13.));
  light = max(0.,gust.z) * smoothstep(0.785,0.82,y) * smoothstep(0.39,0.47,x);
  motion = mix(1.,0.08,smoothstep(0.57,0.82,y));
  motion *= 1.-tower*smoothstep(0.59,0.65,y);
  motion += trees*min(1.,length(gust.xy))*1.15;
  return clamp(t-shift,0.,1.);
}

vec3 litWindows(vec3 color, float light) {
  float gold = smoothstep(0.06,0.24,min(color.r,color.g)-color.b) * smoothstep(0.24,0.5,color.r);
  return mix(color, vec3(1.,0.88,0.43), 0.87*gold*clamp(light,0.,1.));
}
`;
