import { MAX_PEOPLE } from './glsl';

// Los reflejos y las alas se calculan sobre la pintura, sin usar la imagen de cámara.
export const GALLERY_GLSL = `
vec3 crystal(sampler2D img, vec3 base, vec2 t, vec2 tex, vec2 p, float radius, float phase){
  float r = length(p);
  float z = sqrt(max(0.,1.-r*r));
  vec2 offset = p * vec2(1./uAspect,1.) * radius * coverScale(tex);
  vec3 glass = texture(img, clamp(t-offset*(0.47*z),0.,1.)).rgb;
  vec3 rim = mix(vec3(0.54,0.89,0.98),vec3(1.,0.76,0.56),0.5+0.5*sin(6.*p.x+phase));
  glass = mix(glass, rim, 0.06+0.55*pow(1.-z,2.));
  float shine = exp(-90.*dot(p+vec2(.34,.55),p+vec2(.34,.55)));
  float arc = exp(-460.*pow(abs(r-.81),2.))*smoothstep(.48,.99,-p.y-.45*p.x);
  glass += vec3(.99,.97,.85)*(shine*.83+arc*.72);
  glass += rim * (0.66*exp(-1900.*pow(abs(r-.965),2.)) + 0.27*exp(-380.*pow(abs(r-.88),2.))*max(p.y,0.));
  return mix(base,glass,1.-smoothstep(.98,1.,r));
}

float ellipse(vec2 p, vec2 center, vec2 radii) {
  return length((p-center)/radii);
}
vec3 butterfly(vec3 base, vec2 p, float phase, float id){
  float tilt = .24*sin(phase*.64);
  p = mat2(cos(tilt),sin(tilt),-sin(tilt),cos(tilt))*p;
  vec2 q = vec2(abs(p.x)/(.71+.24*cos(phase*3.4)),p.y);
  float body = ellipse(p,vec2(0.,.015),vec2(.052,.37));
  float feeler = abs(abs(p.x)+.64*(p.y+.26));
  float stem = max(1.-smoothstep(.82,1.,body), (1.-smoothstep(.003,.018,feeler))*step(-.6,p.y)*step(p.y,-.26));
  float upper = ellipse(vec2(q.x+.52*q.y,q.y),vec2(.29,-.245),vec2(.41,.44));
  float lower = ellipse(vec2(q.x-.28*q.y,q.y),vec2(.28,.29),vec2(.33,.31));
  float wings = min(upper,lower);
  vec3 blue = vec3(.09,.17,.27);
  float shape = 1.-smoothstep(.97,1.03,wings);
  vec2 cell = vec2(q.x,q.y)*16.;
  vec2 tile = floor(cell);
  float seed = h21(tile);
  float stipple = 1.-smoothstep(.31,.53,length(fract(cell)-.5+.13*(seed-.5)));
  vec3 pigment = mix(vec3(.91,.32,.11),vec3(1.,.84,.22),seed);
  if (mod(id,2.) < 1.) pigment = mix(vec3(.15,.43,.69),vec3(.69,.91,.86),seed);
  if (wings > .76) pigment = seed > .62 ? vec3(1.,.93,.7) : blue;
  vec3 wing = mix(blue,pigment,.35+.65*stipple);
  float vein = abs(sin(9.*atan(q.y,q.x+.01)+.8*q.x));
  wing = mix(wing,blue,.58*(1.-smoothstep(0.,.25,vein)));
  return mix(mix(base,wing,shape),blue,stem);
}

vec3 gallery(sampler2D img, sampler2D field, vec2 tex, vec2 focus, vec2 sd, int kind, float len){
  vec2 sc = coverScale(tex);
  vec2 t = clamp(focus,sc*.5,1.-sc*.5)+(sd-.5)*sc;
  // Mantener inmóviles las juntas y el marco del tríptico.
  float border = min(min(t.x,1.-t.x),min(t.y,1.-t.y));
  float frame = min(abs(t.x-.259),abs(t.x-.742));
  float flow = kind == 2 ? smoothstep(.024,.043,frame)*smoothstep(.04,.08,border) : 1.;
  vec3 col = flowing(img,field,tex,t,len*flow*tex.x/1280.);
  for (int i=0; i<${MAX_PEOPLE}; ++i) {
    if (i>=uCount) break;
    vec4 visitor = uPeople[i];
    float id = uStars[i].w;
    float phase = uTime*1.6 + id*2.39;
    float size = min(.124,.18*uAspect)*min(1.05,.74+visitor.z*1.35);
    vec2 margin = vec2(size/uAspect,size);
    vec2 center = clamp(vec2(visitor.x,1.-visitor.y),margin,1.-margin);
    center.y += .012*sin(phase);
    vec2 p = (sd-center)*vec2(uAspect,1.)/size;
    if (dot(p,p)>1.05) continue;
    vec3 painted = kind==2 ? crystal(img,col,t,tex,p,size,phase) : butterfly(col,p,phase,id);
    col = mix(col,painted,smoothstep(0.,1.,visitor.w));
  }
  return col;
}
`;
