// GLSL for Spatial Architecture: agent cores, fiber-optic edges and the optical post pass.

// 3D simplex noise (Ashima Arts / Stefan Gustavson, MIT).
const SIMPLEX = /* glsl */ `
vec3 mod289(vec3 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 mod289(vec4 x){return x-floor(x*(1.0/289.0))*289.0;}
vec4 permute(vec4 x){return mod289(((x*34.0)+1.0)*x);}
vec4 taylorInvSqrt(vec4 r){return 1.79284291400159-0.85373472095314*r;}
float snoise(vec3 v){
  const vec2 C=vec2(1.0/6.0,1.0/3.0); const vec4 D=vec4(0.0,0.5,1.0,2.0);
  vec3 i=floor(v+dot(v,C.yyy)); vec3 x0=v-i+dot(i,C.xxx);
  vec3 g=step(x0.yzx,x0.xyz); vec3 l=1.0-g; vec3 i1=min(g.xyz,l.zxy); vec3 i2=max(g.xyz,l.zxy);
  vec3 x1=x0-i1+C.xxx; vec3 x2=x0-i2+C.yyy; vec3 x3=x0-D.yyy;
  i=mod289(i);
  vec4 p=permute(permute(permute(i.z+vec4(0.0,i1.z,i2.z,1.0))+i.y+vec4(0.0,i1.y,i2.y,1.0))+i.x+vec4(0.0,i1.x,i2.x,1.0));
  float n_=0.142857142857; vec3 ns=n_*D.wyz-D.xzx;
  vec4 j=p-49.0*floor(p*ns.z*ns.z); vec4 x_=floor(j*ns.z); vec4 y_=floor(j-7.0*x_);
  vec4 x=x_*ns.x+ns.yyyy; vec4 y=y_*ns.x+ns.yyyy; vec4 h=1.0-abs(x)-abs(y);
  vec4 b0=vec4(x.xy,y.xy); vec4 b1=vec4(x.zw,y.zw);
  vec4 s0=floor(b0)*2.0+1.0; vec4 s1=floor(b1)*2.0+1.0; vec4 sh=-step(h,vec4(0.0));
  vec4 a0=b0.xzyw+s0.xzyw*sh.xxyy; vec4 a1=b1.xzyw+s1.xzyw*sh.zzww;
  vec3 p0=vec3(a0.xy,h.x); vec3 p1=vec3(a0.zw,h.y); vec3 p2=vec3(a1.xy,h.z); vec3 p3=vec3(a1.zw,h.w);
  vec4 norm=taylorInvSqrt(vec4(dot(p0,p0),dot(p1,p1),dot(p2,p2),dot(p3,p3)));
  p0*=norm.x; p1*=norm.y; p2*=norm.z; p3*=norm.w;
  vec4 m=max(0.6-vec4(dot(x0,x0),dot(x1,x1),dot(x2,x2),dot(x3,x3)),0.0); m=m*m;
  return 42.0*dot(m*m,vec4(dot(p0,x0),dot(p1,x1),dot(p2,x2),dot(p3,x3)));
}`;

/** Agent core: displaced simplex plasma with a Fresnel rim. */
export const coreShader = {
  vertex: /* glsl */ `
    ${SIMPLEX}
    uniform float uTime; uniform float uEnergy;
    varying vec3 vN; varying vec3 vView; varying float vNoise;
    void main(){
      float n = snoise(position*1.8 + vec3(0.0, uTime*0.35, uTime*0.22));
      vNoise = n;
      vec3 p = position + normal * n * 0.07 * (0.6 + uEnergy);
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      vN = normalize(normalMatrix * normal);
      vView = normalize(-mv.xyz);
      gl_Position = projectionMatrix * mv;
    }`,
  fragment: /* glsl */ `
    uniform vec3 uColor; uniform vec3 uDeep; uniform float uTime; uniform float uDim; uniform float uEnergy;
    varying vec3 vN; varying vec3 vView; varying float vNoise;
    void main(){
      float fres = pow(1.0 - max(dot(normalize(vN), normalize(vView)), 0.0), 2.4);
      float bands = 0.5 + 0.5*sin(vNoise*6.0 + uTime*1.6);
      vec3 col = mix(uDeep, uColor, 0.35 + 0.45*bands);
      col += uColor * fres * (1.9 + uEnergy*2.2);
      col += uColor * 0.35;
      col *= mix(0.12, 1.0, uDim);
      gl_FragColor = vec4(col, 1.0);
    }`,
};

/** Fiber-optic edge: faint guide light plus travelling photon packets (and a burst during simulation). */
export const edgeShader = {
  vertex: /* glsl */ `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragment: /* glsl */ `
    uniform vec3 uColor; uniform float uTime; uniform float uDim; uniform float uActive; uniform float uBurst; uniform float uSpeed;
    varying vec2 vUv;
    void main(){
      float along = vUv.x;
      float core = 1.0 - smoothstep(0.0, 0.5, abs(vUv.y - 0.5));
      float packets = pow(max(0.0, sin((along*7.0 - uTime*uSpeed)*6.2831)), 18.0);
      float burstPos = clamp(uBurst, 0.0, 1.2);
      float burst = (uBurst > 0.0) ? exp(-pow((along - burstPos)*14.0, 2.0)) * 2.6 : 0.0;
      float base = 0.16 + 0.10*uActive;
      float a = (base + packets*0.9*uActive + burst) * core;
      vec3 col = uColor * (0.6 + packets*1.4 + burst*1.6);
      gl_FragColor = vec4(col * mix(0.05, 1.0, uDim), a * mix(0.08, 1.0, uDim));
    }`,
};

/** Optical post: slight chromatic aberration towards the edges, vignette and fine film grain. */
export const opticShader = {
  uniforms: { tDiffuse: { value: null }, uTime: { value: 0 }, uAberration: { value: 0.0018 }, uGrain: { value: 0.022 } },
  vertexShader: /* glsl */ `varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse; uniform float uTime; uniform float uAberration; uniform float uGrain; varying vec2 vUv;
    float hash(vec2 p){ return fract(sin(dot(p, vec2(12.9898,78.233)) + uTime*7.13) * 43758.5453); }
    void main(){
      vec2 d = vUv - 0.5; float r2 = dot(d, d);
      vec2 off = d * uAberration * (0.4 + r2*6.0);
      vec4 c = texture2D(tDiffuse, vUv);
      c.r = texture2D(tDiffuse, vUv + off).r;
      c.b = texture2D(tDiffuse, vUv - off).b;
      c.rgb *= 1.0 - r2*0.55;
      c.rgb += (hash(vUv*vec2(1920.0,1080.0)) - 0.5) * uGrain;
      gl_FragColor = c;
    }`,
};
