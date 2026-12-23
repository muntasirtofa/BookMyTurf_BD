// The rooftop pitch on the home page. One number drives everything: progress, from 0 (kick-off) to 1 (goal).
import {
  AdditiveBlending, BackSide, BoxGeometry, BufferAttribute, BufferGeometry, Color, ConeGeometry, CylinderGeometry, DataTexture,
  DirectionalLight, DoubleSide, Group, HemisphereLight, InstancedBufferAttribute, InstancedBufferGeometry, InstancedMesh, LineSegments,
  LinearFilter, LinearMipmapLinearFilter, Matrix4, Mesh, MeshBasicMaterial, MeshStandardMaterial, PerspectiveCamera, PlaneGeometry,
  Quaternion, RGBAFormat, RepeatWrapping, Scene, ShaderMaterial, SphereGeometry, Sprite, SpriteMaterial, SRGBColorSpace, Vector2, Vector3,
  WebGLRenderer, ACESFilmicToneMapping,
} from 'three';

const HX = 20, HZ = 12.5;            // half the pitch, in metres
const R = 0.17;                      // the ball, slightly oversized so it reads well
const GOAL = { half: 2, height: 2.1 };
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const ease = (t) => t * t * t * (t * (t * 6 - 15) + 10);
const span = (p, a, b) => ease(clamp((p - a) / (b - a)));

// Where the ball goes. The three stops match the three "how it works" steps.
const STOPS = [[0, 0], [7.5, -5], [13, 4], [20.95, -0.8]].map(([x, z]) => new Vector3(x, R, z));
const LEGS = [[0.13, 0.32], [0.42, 0.58], [0.71, 0.8]];

const CAMERA = [
  // progress, position, look at
  [0.0, [-1.5, 0.36, 0.1], [6, 1.02, -1.35]],
  [0.1, [-1.7, 0.42, 0.1], [6, 1.0, -1.2]],
  [0.24, [-5.5, 7.6, 7.6], [5.5, 0, -1.6]],
  [0.4, [-1.5, 6.4, 6.2], [7.4, 0, -2.6]],
  [0.52, [3.5, 6.2, 10.5], [11.6, 0, 0.2]],
  [0.66, [8.4, 2.6, 8.4], [15.5, 0.6, 1.3]],
  [0.72, [10.4, 1.3, 5.6], [18.5, 0.9, 0.6]],
  [0.84, [24.4, 1.0, -2.6], [18.6, 0.95, 1.9]],
  [1.0, [26.0, 1.5, -2.9], [17.5, 1.15, 2.6]],
].map(([p, a, b]) => ({ p, pos: new Vector3(...a), look: new Vector3(...b) }));

const PITCH_GLSL = /* glsl */ `
  const vec2 H = vec2(${HX.toFixed(1)}, ${HZ.toFixed(1)});
  float stroke(float d, float w, float aa) { return 1.0 - smoothstep(w - aa, w + aa, abs(d)); }
  // White markings, 0..1
  float marks(vec2 p, float aa) {
    float w = 0.05; vec2 q = abs(p);
    float inside = step(q.x, H.x + w) * step(q.y, H.y + w);
    float m = max(stroke(q.x - H.x, w, aa), stroke(q.y - H.y, w, aa));
    m = max(m, stroke(p.x, w, aa));
    m = max(m, stroke(length(p) - 3.0, w, aa));
    m = max(m, stroke(length(vec2(q.x - H.x, p.y)) - 5.0, w, aa));
    m = max(m, 1.0 - smoothstep(0.09 - aa, 0.09 + aa, length(vec2(q.x - H.x + 6.0, p.y))));
    return m * inside;
  }
  float hash(vec2 p) { p = fract(p * vec2(234.34, 435.345)); p += dot(p, p + 34.23); return fract(p.x * p.y); }
  float noise(vec2 p) { vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
    return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + 1.0), f.x), f.y); }
  vec3 turf(vec2 p) {
    float s = smoothstep(-0.04, 0.04, sin(p.x * 3.14159 / 2.5));
    vec3 c = mix(vec3(0.006, 0.050, 0.016), vec3(0.018, 0.096, 0.028), s);
    c = mix(c, mix(vec3(0.045, 0.185, 0.040), vec3(0.085, 0.275, 0.062), s), uDay);
    return c * (0.78 + 0.4 * noise(p * 1.7));
  }
  float lamps(vec2 p) {     // pools of light from the four masts
    vec2 q = abs(p) - vec2(13.0, 7.0);
    return mix(0.34 + 1.25 * exp(-dot(q, q) / 62.0), 1.05, uDay);
  }
  // A footballer's four shadows, or one from the sun
  float shadow(vec2 p, vec3 ball) {
    float s = 0.0; float lift = max(ball.y - ${R.toFixed(2)}, 0.0);
    for (int i = 0; i < 4; i++) {
      vec2 mast = vec2(i < 2 ? -21.5 : 21.5, mod(float(i), 2.0) < 0.5 ? -14.0 : 14.0);
      vec2 dir = normalize(ball.xz - mast); vec2 d = p - ball.xz - dir * lift * 1.6;
      float along = dot(d, dir), across = dot(d, vec2(-dir.y, dir.x));
      float l = smoothstep(-0.08, 0.04, along) * (1.0 - smoothstep(0.1, 1.0, along));
      s += l * (1.0 - smoothstep(0.08, 0.17 + along * 0.05, abs(across))) * mix(0.33, i == 0 ? 0.62 : 0.0, uDay);
    }
    vec2 c = p - ball.xz; s += 0.6 * exp(-dot(c, c) / 0.02) * exp(-lift * 6.0);
    return clamp(s, 0.0, 0.85);
  }
`;
const FOG_GLSL = /* glsl */ `
  vec3 haze(vec3 c, float d) { return mix(mix(vec3(0.018, 0.045, 0.034), vec3(0.60, 0.72, 0.74), uDay), c, exp(-d * d * 0.00034)); }
`;
const DAY = 'uniform float uDay;';   // 0 at night, 1 by day
const OUT = '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n';

// The 32 panels of a football: 12 pentagons and 20 hexagons.
function ballTextures() {
  const g = (1 + Math.sqrt(5)) / 2, faces = [];
  const add = (x, y, z, h) => { const l = Math.hypot(x, y, z); faces.push([x / l / h, y / l / h, z / l / h, h > 0.92]); };
  for (const a of [-1, 1]) for (const b of [-g, g]) { add(0, a, b, 0.9393); add(a, b, 0, 0.9393); add(b, 0, a, 0.9393); }
  for (const a of [-1, 1]) for (const b of [-1, 1]) for (const c of [-1, 1]) add(a, b, c, 0.9149);
  for (const a of [-1 / g, 1 / g]) for (const b of [-g, g]) { add(0, a, b, 0.9149); add(a, b, 0, 0.9149); add(b, 0, a, 0.9149); }
  const W = 768, H = 384, colour = new Uint8Array(W * H * 4), bump = new Uint8Array(W * H * 4);
  for (let j = 0; j < H; j++) {
    const th = Math.PI * (1 - (j + 0.5) / H), y = Math.cos(th), s = Math.sin(th);
    for (let i = 0; i < W; i++) {
      const ph = (2 * Math.PI * (i + 0.5)) / W, x = -Math.cos(ph) * s, z = Math.sin(ph) * s;
      let a = -9, b = -9, pent = false;
      for (const f of faces) {
        const d = x * f[0] + y * f[1] + z * f[2];
        if (d > a) { b = a; a = d; pent = f[3]; } else if (d > b) b = d;
      }
      const seam = clamp((a - b) / 0.016), k = (j * W + i) * 4, wear = 6 * Math.sin(x * 9 + y * 7) * Math.sin(z * 11);
      const base = pent ? [16, 20, 18] : [236 + wear, 240 + wear, 234 + wear];
      const dim = 0.25 + 0.75 * seam;
      colour[k] = base[0] * dim; colour[k + 1] = base[1] * dim; colour[k + 2] = base[2] * dim; colour[k + 3] = 255;
      bump[k] = bump[k + 1] = bump[k + 2] = 255 * clamp((a - b) / 0.05) ** 0.6; bump[k + 3] = 255;
    }
  }
  return [colour, bump].map((data, n) => {
    const t = new DataTexture(data, W, H, RGBAFormat);
    if (n === 0) t.colorSpace = SRGBColorSpace;
    t.wrapS = RepeatWrapping; t.magFilter = LinearFilter; t.minFilter = LinearMipmapLinearFilter;
    t.generateMipmaps = true; t.anisotropy = 4; t.needsUpdate = true;
    return t;
  });
}

function glowTexture() {
  const N = 128, d = new Uint8Array(N * N * 4);
  for (let y = 0; y < N; y++) for (let x = 0; x < N; x++) {
    const r = Math.hypot(x - 63.5, y - 63.5) / 63.5, k = (y * N + x) * 4;
    d[k] = 255; d[k + 1] = 246; d[k + 2] = 224;
    d[k + 3] = 255 * clamp(1 - r) ** 2.6;
  }
  const t = new DataTexture(d, N, N, RGBAFormat);
  t.colorSpace = SRGBColorSpace; t.magFilter = LinearFilter; t.minFilter = LinearFilter; t.needsUpdate = true;
  return t;
}

export function createPitch(canvas, { still = false, day = false, paused = () => false, onFail } = {}) {
  const small = Math.min(innerWidth, innerHeight) < 700;
  const renderer = new WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;
  renderer.debug.onShaderError = (gl, program, vs, fs) => { console.warn('Shader problem:', gl.getShaderInfoLog(vs) || gl.getShaderInfoLog(fs) || gl.getProgramInfoLog(program)); onFail?.(); };
  const scene = new Scene();
  scene.background = new Color(0x07100b);
  const camera = new PerspectiveCamera(42, 1, 0.05, 260);
  const u = {
    uTime: { value: 0 }, uBall: { value: STOPS[0].clone() }, uCentre: { value: new Vector2() }, uPass: { value: new Vector3() },
    uDay: { value: 0 }, uFade: { value: 1 }, uBulge: { value: 0 },
  };
  const shader = (vertexShader, fragmentShader, extra) => new ShaderMaterial({ uniforms: u, vertexShader, fragmentShader, ...extra });

  // Sky, brighter near the horizon where the city is
  scene.add(new Mesh(new SphereGeometry(200, 32, 20), shader(
    'varying vec3 vP; void main(){ vP = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }',
    `${DAY} varying vec3 vP; void main(){ float h = max(vP.y, 0.0);
      vec3 c = mix(vec3(0.030,0.066,0.050), vec3(0.0022,0.0065,0.0065), pow(h, 0.42));
      c += vec3(0.075,0.046,0.012) * exp(-h * 15.0) * (0.55 + 0.45 * sin(atan(vP.z, vP.x) * 2.0 + 1.0));
      c = mix(c, mix(vec3(0.72, 0.84, 0.88), vec3(0.16, 0.40, 0.74), pow(h, 0.55)), uDay);
      gl_FragColor = vec4(c, 1.0); ${OUT} }`, { side: BackSide, depthWrite: false })));

  // Ground, markings, shadows and the dashed pass lines
  const ground = new Mesh(new PlaneGeometry(150, 150).rotateX(-Math.PI / 2), shader(
    'varying vec3 vW; void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }',
    `${DAY} varying vec3 vW; uniform vec3 uBall, uPass; uniform float uTime; ${PITCH_GLSL} ${FOG_GLSL}
     float pass(vec2 p, vec2 a, vec2 b, float t, float aa) {
       vec2 ab = b - a; float L = length(ab); vec2 d = ab / L; float s = dot(p - a, d), o = abs(dot(p - a, vec2(-d.y, d.x)));
       float dash = smoothstep(0.0, 0.08, 0.5 - abs(fract(s / 0.7) - 0.5) - 0.18);
       return step(0.45, s) * step(s, min(L * t, L - 0.45)) * dash * (1.0 - smoothstep(0.045, 0.045 + aa, o));
     }
     float ring(vec2 p, vec2 c, float t, float aa) {
       float pulse = 0.55 + 0.12 * sin(uTime * 2.5); return stroke(length(p - c) - pulse, 0.035, aa) * smoothstep(0.75, 1.0, t);
     }
     void main(){
       vec2 p = vW.xz; float aa = max(fwidth(p.x), fwidth(p.y)) * 0.9; float dist = distance(cameraPosition, vW);
       vec2 q = abs(p); vec3 c;
       float on = step(q.x, H.x + 7.5) * step(q.y, H.y + 1.6);
       vec3 field = turf(p) * (0.85 + 0.3 * hash(floor(p * 60.0)));
       field = mix(field, vec3(0.72, 0.80, 0.74), marks(p, aa) * 0.92);
       c = mix(mix(vec3(0.020, 0.026, 0.024), vec3(0.34, 0.37, 0.35), uDay) * (0.6 + 0.8 * noise(p * 0.8)), field, on) * lamps(p) * (1.0 - shadow(p, uBall));
       vec2 A = vec2(${STOPS[0].x}, ${STOPS[0].z}), B = vec2(${STOPS[1].x}, ${STOPS[1].z}), C = vec2(${STOPS[2].x}, ${STOPS[2].z}), D = vec2(${STOPS[3].x}, ${STOPS[3].z});
       float g = pass(p, A, B, uPass.x, aa) + pass(p, B, C, uPass.y, aa) + pass(p, C, D, uPass.z, aa);
       g += ring(p, B, uPass.x, aa) + ring(p, C, uPass.y, aa);
       c = mix(c, vec3(1.0, 0.42, 0.035), clamp(g, 0.0, 1.0) * 0.95);
       gl_FragColor = vec4(haze(c, dist), 1.0); ${OUT}
     }`));
  scene.add(ground);

  // Grass: one patch of blades that travels with the camera
  const COUNT = small ? 26000 : 62000, PATCH = small ? 5.4 : 7.5;
  const blade = new InstancedBufferGeometry();
  blade.setAttribute('position', new BufferAttribute(new Float32Array([-1, 0, 0, 1, 0, 0, -0.8, 0.4, 0, 0.8, 0.4, 0, -0.45, 0.75, 0, 0.45, 0.75, 0, 0, 1, 0]), 3));
  blade.setIndex([0, 1, 2, 2, 1, 3, 2, 3, 4, 4, 3, 5, 4, 5, 6]);
  const root = new Float32Array(COUNT * 4);
  for (let i = 0; i < COUNT; i++) root.set([Math.random() * PATCH, Math.random() * PATCH, Math.random() * Math.PI * 2, Math.random()], i * 4);
  blade.setAttribute('aRoot', new InstancedBufferAttribute(root, 4));
  const grass = new Mesh(blade, shader(
    `${DAY} attribute vec4 aRoot; varying vec3 vC; varying float vD; uniform vec3 uBall; uniform vec2 uCentre; uniform float uTime, uFade; ${PITCH_GLSL}
     void main(){
       float S = ${PATCH.toFixed(1)}; vec2 p = mod(aRoot.xy - uCentre + S * 0.5, S) - S * 0.5 + uCentre;
       vec2 e = abs(p - uCentre) / (S * 0.5); float edge = 1.0 - smoothstep(0.72, 1.0, max(e.x, e.y));
       vec2 q = abs(p); edge *= step(q.x, H.x + 7.5) * step(q.y, H.y + 1.6);
       float h = (0.034 + 0.030 * aRoot.w) * edge * uFade; float t = position.y;
       vec2 side = vec2(cos(aRoot.z), sin(aRoot.z)); vec2 lean = vec2(-side.y, side.x) * (0.25 + 0.5 * fract(aRoot.w * 7.0));
       lean += 0.22 * vec2(sin(uTime * 1.3 + p.x * 1.6 + p.y * 0.7), cos(uTime * 1.1 + p.y * 1.9));
       vec2 off = p - uBall.xz; float near = length(off); float lift = max(uBall.y - ${R.toFixed(2)}, 0.0);
       float push = (1.0 - smoothstep(0.06, 0.24, near)) * exp(-lift * 9.0);
       lean += off / max(near, 0.01) * push * 2.4; h *= 1.0 - push * 0.55;
       vec3 w = vec3(p.x, 0.0, p.y); w.xz += side * position.x * 0.0052 * edge + lean * h * t * t; w.y = h * t;
       float white = marks(p, 0.012);
       vec3 c = turf(p) * mix(mix(0.35, 2.3, t), mix(0.5, 1.7, t), uDay) * (0.8 + 0.5 * aRoot.w);
       c = mix(c, vec3(0.78, 0.86, 0.80) * mix(0.35, 1.05, t), white);
       vC = c * lamps(p) * (1.0 - shadow(p, uBall)); vec4 v = viewMatrix * vec4(w, 1.0); vD = length(v.xyz); gl_Position = projectionMatrix * v;
     }`,
    `${DAY} varying vec3 vC; varying float vD; ${FOG_GLSL} void main(){ gl_FragColor = vec4(haze(vC, vD), 1.0); ${OUT} }`, { side: DoubleSide }));
  grass.frustumCulled = false;
  scene.add(grass);

  // Ball
  const [map, bumpMap] = ballTextures();
  const ball = new Mesh(new SphereGeometry(R, 56, 40), new MeshStandardMaterial({ map, bumpMap, bumpScale: 1.6, roughness: 0.42 }));
  const ambient = new HemisphereLight(0x9fc6b4, 0x1f6a35, 0.75), night = [];
  scene.add(ball, ambient);
  const glow = new SpriteMaterial({ map: glowTexture(), blending: AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.9 });
  const steel = new MeshBasicMaterial({ color: 0x1b2622 }), lamp = new MeshBasicMaterial({ color: new Color(6, 5.6, 4.8) });
  const beam = shader(
    'varying vec2 vUv; varying vec3 vN, vV; void main(){ vUv = uv; vec4 v = modelViewMatrix * vec4(position,1.0); vN = normalize(normalMatrix * normal); vV = normalize(-v.xyz); gl_Position = projectionMatrix * v; }',
    `varying vec2 vUv; varying vec3 vN, vV; void main(){ float f = pow(abs(dot(normalize(vN), normalize(vV))), 2.2);
      gl_FragColor = vec4(vec3(1.0, 0.95, 0.82) * f * pow(vUv.y, 2.6) * 0.17, 1.0); ${OUT} }`,
    { blending: AdditiveBlending, depthWrite: false, transparent: true, side: DoubleSide });
  const lampGeo = new BoxGeometry(0.62, 0.42, 0.1), poleGeo = new CylinderGeometry(0.1, 0.16, 11, 8);
  const coneGeo = new ConeGeometry(4.6, 15, 40, 1, true).translate(0, -7.5, 0);
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    const mast = new Group(), head = new Group();
    const pole = new Mesh(poleGeo, steel); pole.position.y = 5.5;
    for (let i = 0; i < 6; i++) { const l = new Mesh(lampGeo, lamp); l.position.set(((i % 3) - 1) * 0.78, Math.floor(i / 3) * 0.56, 0); head.add(l); }
    head.position.y = 11.2;
    const halo = new Sprite(glow); halo.scale.setScalar(9.5); halo.position.y = 11.4;
    const cone = new Mesh(coneGeo, beam); cone.position.y = 11.3;
    cone.quaternion.setFromUnitVectors(new Vector3(0, -1, 0), new Vector3(-sx * 9, -11, -sz * 8).normalize());
    night.push(halo, cone);
    mast.add(pole, head, halo, cone);
    mast.position.set(sx * 21.5, 0, sz * 14);
    scene.add(mast);
    head.lookAt(0, 0, 0);
    const sun = new DirectionalLight(0xfff2dc, sx < 0 ? 1.0 : 1.55); sun.position.set(sx * 21.5, 11, sz * 14); scene.add(sun);
  }

  // Fence around the roof
  const fence = shader(
    'varying vec2 vP; varying float vD; void main(){ vP = position.xy; vec4 v = modelViewMatrix * vec4(position,1.0); vD = length(v.xyz); gl_Position = projectionMatrix * v; }',
    `varying vec2 vP; varying float vD; void main(){
       vec2 g = vec2(vP.x + vP.y, vP.x - vP.y) * 2.6; vec2 w = fwidth(g); vec2 l = 1.0 - smoothstep(vec2(0.0), w * 1.2 + 0.02, abs(fract(g - 0.5) - 0.5));
       float a = max(l.x, l.y) * clamp(0.32 / max(w.x, w.y), 0.12, 1.0) * 0.22;
       float post = 1.0 - smoothstep(0.03, 0.05 + fwidth(vP.x), abs(fract(vP.x / 4.0 + 0.5) - 0.5) * 4.0);
       gl_FragColor = vec4(vec3(0.34, 0.46, 0.40), max(a, post * 0.6) * exp(-vD * 0.02)); ${OUT} }`,
    { transparent: true, depthWrite: false, side: DoubleSide });
  for (const [w, x, z, r] of [[56, 0, -15.2, 0], [56, 0, 15.2, 0], [30.4, 28, 0, 1], [30.4, -28, 0, 1]]) {
    const m = new Mesh(new PlaneGeometry(w, 7), fence); m.position.set(x, 3.5, z); m.rotation.y = r * Math.PI / 2; scene.add(m);
  }

  // Goals and nets
  const white = new MeshStandardMaterial({ color: 0xf2f5f0, roughness: 0.4, emissive: 0x39443d });
  const net = shader(
    `uniform vec3 uBall; uniform float uBulge; attribute float aFree; varying float vD; void main(){ vec3 p = position;
       vec3 w = (modelMatrix * vec4(p, 1.0)).xyz; float d = distance(w.yz, uBall.yz); w.x += step(0.0, w.x) * uBulge * aFree * 0.55 * exp(-d * d * 1.7);
       vec4 v = viewMatrix * vec4(w, 1.0); vD = length(v.xyz); gl_Position = projectionMatrix * v; }`,
    `varying float vD; void main(){ gl_FragColor = vec4(vec3(0.80, 0.88, 0.83), 0.5 * exp(-vD * 0.045)); ${OUT} }`, { transparent: true, depthWrite: false });
  const depth = (y) => 1.55 - 0.7 * (y / GOAL.height);
  const netGeo = () => {
    const v = [], free = [], step = 0.14, { half, height } = GOAL;
    const line = (a, b, n) => { for (let i = 0; i < n; i++) for (const t of [i / n, (i + 1) / n]) {
      const p = a.map((s, k) => s + (b[k] - s) * t); v.push(...p); free.push(clamp(p[0] / 0.8) * clamp(p[1] / 0.25)); } };
    for (let z = -half; z <= half + 0.01; z += step) { line([depth(0), 0, z], [depth(height), height, z], 14); line([0, height, z], [depth(height), height, z], 3); }
    for (let y = 0; y <= height + 0.01; y += step) { line([depth(y), y, -half], [depth(y), y, half], 28); for (const z of [-half, half]) line([0, y, z], [depth(y), y, z], 4); }
    for (const z of [-half, half]) for (let x = step; x < 1.55; x += step) line([x, 0, z], [x, x <= depth(height) ? height : height * (1.55 - x) / 0.7, z], 6);
    const g = new BufferGeometry();
    g.setAttribute('position', new BufferAttribute(new Float32Array(v), 3)); g.setAttribute('aFree', new BufferAttribute(new Float32Array(free), 1));
    return g;
  };
  const netShape = netGeo(), postGeo = new CylinderGeometry(0.055, 0.055, GOAL.height, 12), barGeo = new CylinderGeometry(0.055, 0.055, GOAL.half * 2 + 0.11, 12).rotateX(Math.PI / 2);
  for (const s of [-1, 1]) {
    const goal = new Group();
    for (const z of [-GOAL.half, GOAL.half]) { const post = new Mesh(postGeo, white); post.position.set(0, GOAL.height / 2, z); goal.add(post); }
    const bar = new Mesh(barGeo, white); bar.position.y = GOAL.height;
    const n = new LineSegments(netShape, net); n.frustumCulled = false;
    goal.add(bar, n); goal.position.x = s * HX; goal.rotation.y = s < 0 ? Math.PI : 0; scene.add(goal);
  }

  // Dhaka around the roof
  const N = 190, city = new InstancedMesh(new BoxGeometry(1, 1, 1).translate(0, 0.5, 0), shader(
    `varying vec3 vW, vN; varying float vId; void main(){ vec4 w = instanceMatrix * vec4(position,1.0); vW = w.xyz; vN = normal; vId = float(gl_InstanceID); gl_Position = projectionMatrix * viewMatrix * w; }`,
    `${DAY} varying vec3 vW, vN; varying float vId; ${PITCH_GLSL} ${FOG_GLSL}
     void main(){ float along = abs(vN.x) > 0.5 ? vW.z : vW.x; vec2 g = vec2(along / 1.5, vW.y / 2.5); vec2 i = floor(g), f = fract(g);
       float id = floor(vId + 0.5); float r = hash(i + id * 3.17); float busy = 0.14 + 0.26 * hash(vec2(id, 7.0));
       float pane = smoothstep(0.16, 0.24, f.x) * smoothstep(0.84, 0.76, f.x) * smoothstep(0.24, 0.32, f.y) * smoothstep(0.82, 0.74, f.y);
       vec3 warm = mix(vec3(1.0, 0.50, 0.16), vec3(0.75, 0.95, 0.86), step(0.72, hash(i.yx + id)));
       vec3 c = vec3(0.010, 0.017, 0.015) * (0.7 + 0.8 * hash(vec2(id, 1.0)));
       if (abs(vN.y) < 0.5) c += warm * pane * step(1.0 - busy, r) * (0.05 + 0.34 * fract(r * 31.0));
       vec3 wall = mix(vec3(0.46, 0.50, 0.49), vec3(0.62, 0.55, 0.47), hash(vec2(id, 4.0))) * (0.7 + 0.4 * hash(vec2(id, 1.0))) * (abs(vN.x) > 0.5 ? 0.78 : 1.0);
       if (abs(vN.y) < 0.5) wall = mix(wall, vec3(0.16, 0.24, 0.29), pane * 0.8);
       c = mix(c, wall, uDay);
       float d = distance(cameraPosition, vW); gl_FragColor = vec4(mix(mix(vec3(0.020, 0.044, 0.033), vec3(0.66, 0.78, 0.81), uDay), c, exp(-d * mix(0.0085, 0.011, uDay))), 1.0); ${OUT} }`), N);
  const m = new Matrix4(), q = new Quaternion();
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < N; i++) {
    const a = (i / N) * Math.PI * 2 + rnd() * 0.05, far = 50 + rnd() * 80;
    const h = 5 + rnd() * 13 + (rnd() > 0.86 ? 16 : 0);
    m.compose(new Vector3(Math.cos(a) * far * 1.12, -8, Math.sin(a) * far), q, new Vector3(6 + rnd() * 8, 8 + h, 6 + rnd() * 8)); city.setMatrixAt(i, m);
  }
  city.frustumCulled = false;
  scene.add(city);

  // Moves everything for a given progress
  const at = new Vector3(), look = new Vector3(), previous = STOPS[0].clone(), axis = new Vector3(), spin = new Quaternion(), pointer = new Vector2(), lagged = new Vector2();
  let target = 0, p = 0, portrait = false;
  function pose(dt) {
    const t = LEGS.map(([a, b], i) => (i === 2 ? clamp((p - a) / (b - a)) : span(p, a, b)));
    u.uPass.value.set(...t);
    const leg = t[2] > 0 ? 2 : t[1] > 0 ? 1 : 0;
    ball.position.lerpVectors(STOPS[leg], STOPS[leg + 1], t[leg]);
    if (leg === 2) {
      const drop = clamp((p - LEGS[2][1]) / 0.07), top = 1.12;
      ball.position.y = R + (t[2] < 1 ? Math.sin(t[2] * Math.PI * 0.62) / Math.sin(Math.PI * 0.62) * top : top * (1 - drop * drop));
      u.uBulge.value = clamp((t[2] - 0.93) / 0.07) * (1 - 0.72 * ease(drop));
    } else u.uBulge.value = 0;
    axis.subVectors(ball.position, previous);
    const roll = Math.hypot(axis.x, axis.z);
    if (roll > 1e-5) { spin.setFromAxisAngle(new Vector3(axis.z, 0, -axis.x).normalize(), roll / R * 0.55); ball.quaternion.premultiply(spin); }
    previous.copy(ball.position);
    u.uBall.value.copy(ball.position);

    let i = 0; while (i < CAMERA.length - 2 && p > CAMERA[i + 1].p) i++;
    const a = CAMERA[i], b = CAMERA[i + 1], k = i === 0 ? clamp((p - a.p) / (b.p - a.p)) : ease(clamp((p - a.p) / (b.p - a.p))) * 0.5 + 0.5 * clamp((p - a.p) / (b.p - a.p));
    at.lerpVectors(a.pos, b.pos, k); look.lerpVectors(a.look, b.look, k);
    const start = 1 - span(p, 0.08, 0.22);
    if (portrait) { at.x -= 0.5 * start; at.y += 0.16 * start; look.z += 1.05 * start; look.y += 0.62 * start - 0.75 * span(p, 0.7, 0.84); }
    lagged.lerp(pointer, 1 - Math.exp(-dt * 3));
    at.z += lagged.x * (0.1 + 0.5 * (1 - start)); at.y = Math.max(0.24, at.y - lagged.y * (0.05 + 0.3 * (1 - start)));
    camera.position.copy(at); camera.lookAt(look);
    const dir = look.sub(at).setY(0).normalize();
    u.uCentre.value.set(at.x + dir.x * PATCH * 0.42, at.z + dir.z * PATCH * 0.42);
    u.uFade.value = 1 - clamp((at.y - 1.8) / 1.8);
    grass.visible = u.uFade.value > 0;
  }

  let frame = 0, last = 0, w = 0, h = 0, slow = 0, ratio = Math.min(devicePixelRatio || 1, small ? 1.6 : 1.75);
  function resize() {
    const box = canvas.getBoundingClientRect();
    if (!box.width || (box.width === w && box.height === h)) return;
    w = box.width; h = box.height; portrait = w / h < 0.9;
    camera.aspect = w / h; camera.fov = portrait ? 56 : 42; camera.updateProjectionMatrix();
    renderer.setPixelRatio(ratio); renderer.setSize(w, h, false);
    if (!frame) draw(0);
  }
  function draw(dt) {
    p += (target - p) * (still ? 1 : 1 - Math.exp(-dt * 7));
    if (Math.abs(target - p) < 1e-5) p = target;
    pose(dt); renderer.render(scene, camera);
  }
  function loop(now) {
    frame = requestAnimationFrame(loop);
    if (paused()) { last = now; return; }   // the liquid is spreading and needs the graphics card
    const before = last, dt = Math.min((now - last) / 1000, 0.1); last = now;
    // Slower computers get fewer pixels rather than a slideshow
    slow = dt > 0.03 && now - before < 250 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 40 && ratio > 0.8) { ratio = Math.max(0.75, ratio * 0.75); slow = 0; renderer.setPixelRatio(ratio); renderer.setSize(w, h, false); }
    u.uTime.value += dt; draw(dt);
  }
  function setDay(on) {
    if (u.uDay.value === Number(on)) return;
    u.uDay.value = Number(on);
    for (const o of night) o.visible = !on;
    lamp.color.set(on ? 0x8c9692 : 0xffffff); if (!on) lamp.color.setRGB(6, 5.6, 4.8);
    steel.color.set(on ? 0x56625d : 0x1b2622); ambient.intensity = on ? 1.9 : 0.75;
    renderer.toneMappingExposure = on ? 1.1 : 1.25;
    if (w) draw(0);
  }
  setDay(day);
  resize();
  return {
    setDay,
    setProgress(v) { target = clamp(v); if (!frame && !still) draw(1); },
    setPointer(x, y) { pointer.set(x, y); },
    resize,
    start() { if (!frame && !still) { last = performance.now(); frame = requestAnimationFrame(loop); } },
    stop() { cancelAnimationFrame(frame); frame = 0; },
    dispose() {
      cancelAnimationFrame(frame);
      scene.traverse((o) => { o.geometry?.dispose(); o.material?.dispose?.(); });
      map.dispose(); bumpMap.dispose(); glow.map.dispose(); renderer.dispose();
    },
  };
}
