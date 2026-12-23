// The liquid that carries the page from one mode to the other. It reaches in from the top right corner as thin
// strands, webs together over the middle, closes over the bottom left corner, and drains away in the same direction.
// Two passes: the shape is worked out on a small texture, then lit and cut out sharply at full size.
const COVER = 1050, DRAIN = 900, LEAD = 0.8;
const IN = [0.02, 1.72], OUT = [-0.64, 1.3];   // where each front starts and ends; 0 and 1 are the two corners

const VERT = `#version 300 es
in vec2 a; out vec2 uv; void main(){ uv = a * 0.5 + 0.5; gl_Position = vec4(a, 0.0, 1.0); }`;

const SHAPE = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform vec2 uSize; uniform float uIn, uOut, uTime, uSeed;
vec2 hash2(vec2 p){ vec3 q = fract(vec3(p.xyx) * vec3(.1031, .1030, .0973)); q += dot(q, q.yzx + 33.33); return fract((q.xx + q.yz) * q.zy); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash2(i).x, hash2(i + vec2(1, 0)).x, f.x), mix(hash2(i + vec2(0, 1)).x, hash2(i + 1.0).x, f.x), f.y); }
vec2 centre(vec2 c){ return c + 0.5 + 0.36 * sin(uTime * 0.9 + 6.2831 * hash2(c + uSeed)); }
// How thick the liquid is allowed to be at this distance behind the front: nothing, strands, webs, solid.
float thick(float a){ a = clamp(a / ${LEAD.toFixed(2)}, -0.3, 1.0); return a < 0.0 ? a * 0.8 : 0.055 + 0.42 * a + 1.5 * a * a * a * a; }
void main(){
  vec2 far = 1.0 - uv, px = far * uSize;                         // measured from the top right corner
  float s = length(far) * 0.7071;                                // 0 in that corner, 1 in the opposite one
  float unit = clamp(sqrt(uSize.x * uSize.y) * 0.2, 105.0, 230.0);
  vec2 p = px / unit;
  vec2 bend = vec2(noise(p * 0.55 + uSeed + uTime * 0.12), noise(p * 0.55 + 31.7 - uSeed)) - 0.5;
  p += bend * 1.5 + (vec2(noise(p * 1.7 + 7.3), noise(p * 1.7 + 19.1)) - 0.5) * 0.36;
  float front = (noise(p * 0.75 + 3.1 + uSeed) - 0.5) * 0.24;    // some places run ahead
  float a = uIn - s + front, b = s - uOut + front;
  vec2 dir = normalize(far * uSize + 1.0), side = vec2(-dir.y, dir.x);
  p = vec2(dot(p, vec2(0.7071)) * 0.62, dot(p, vec2(-0.7071, 0.7071)) * 1.06);   // holes are longer along the way
  vec2 cell = floor(p), c1 = cell; float d1 = 9.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) { vec2 c = centre(cell + vec2(x, y)); float d = distance(p, c); if (d < d1) { d1 = d; c1 = c; } }
  float loose = 1.0 - smoothstep(0.0, 0.3, min(a, b)), sum = 0.0;
  for (int y = -1; y <= 1; y++) for (int x = -1; x <= 1; x++) {
    vec2 c = centre(cell + vec2(x, y)), n = c - c1; float l = length(n); if (l < 0.001) continue;
    // near the edge, strands that lie across the flow let go first: that leaves free tips
    sum += exp(-11.0 * (distance(p, c) - d1 + loose * 0.42 * smoothstep(0.45, 1.0, abs(n.x) / l)));
  }
  float edge = -log(sum + 1e-6) / 11.0 + loose * 0.1 * noise(p * 2.3 + 5.0);
  float h = min(thick(a), thick(b)) - edge * 0.92;
  // the corner it pours from is solid early, and drops fly ahead of the tips
  if (uIn < 5.0) h = max(h, (uIn * 0.4 - 0.03 - s) * 2.6 + front * 1.6 - edge * 0.5);
  vec2 g = px / (unit * 0.62), gi = floor(g), r = hash2(gi + uSeed * 3.0), at = gi + 0.3 + 0.4 * r;
  float ahead = min(a, b), size = 0.2 * (0.3 + 0.7 * r.y) * smoothstep(-0.16, -0.05, ahead) * (1.0 - smoothstep(0.05, 0.16, ahead)) * step(0.7, r.x);
  vec2 q = g - at; q = vec2(dot(q, dir), dot(q, side) * 1.5);
  h = max(h, (size - length(q)) * 0.9 - step(size, 0.001));
  o = vec4(h, 0.0, 0.0, 1.0);
}`;

const LIGHT = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D uMap; uniform vec2 uTexel; uniform vec3 uBase; uniform float uDark, uSheen, uPx, uWide;
float at(vec2 p){ vec2 t = p / uTexel - 0.5, i = floor(t), f = t - i;     // smooth upscaling with four reads
  vec2 w0 = (1.0 - f) * (1.0 - f) * (1.0 - f) / 6.0, w1 = (4.0 - 6.0 * f * f + 3.0 * f * f * f) / 6.0, w3 = f * f * f / 6.0, w2 = 1.0 - w0 - w1 - w3;
  vec2 g0 = w0 + w1, g1 = w2 + w3, h0 = (i - 0.5 + w1 / g0) * uTexel, h1 = (i + 1.5 + w3 / g1) * uTexel;
  return g0.y * (g0.x * texture(uMap, h0).r + g1.x * texture(uMap, vec2(h1.x, h0.y)).r) + g1.y * (g0.x * texture(uMap, vec2(h0.x, h1.y)).r + g1.x * texture(uMap, h1).r); }
void main(){
  float h = at(uv); vec2 e = uTexel * uWide;
  vec2 slope = vec2(at(uv + vec2(e.x, 0)) - at(uv - vec2(e.x, 0)), at(uv + vec2(0, e.y)) - at(uv - vec2(0, e.y))) * uPx;
  float cover = clamp(0.5 + h / max(length(slope) * 0.5 / uPx * 0.42, 0.0008) * 0.5, 0.0, 1.0);
  float round_ = exp(-max(h, 0.0) * 5.5);                                    // steep at the rim, flat inside
  vec3 n = normalize(vec3(-slope * (0.35 + 5.0 * round_), 1.0));
  vec3 key = normalize(vec3(-0.45, 0.75, 0.62)), back = normalize(vec3(0.75, -0.4, 0.5));
  float tilt = 1.0 - n.z, shine = pow(max(dot(n, key), 0.0), 26.0) * smoothstep(0.03, 0.25, tilt), rim = pow(max(dot(n, back), 0.0), 14.0) * smoothstep(0.05, 0.4, tilt);
  // the thin bright line that runs just inside every edge
  float line = smoothstep(0.012, 0.035, h) * (1.0 - smoothstep(0.045, 0.12, h)) * (0.18 + 0.82 * max(dot(normalize(-slope + 1e-5), normalize(key.xy)), 0.0));
  shine = min(shine + line * 0.55, 1.0);
  vec3 dark = uBase + vec3(0.80, 0.93, 0.86) * shine * 0.95 + vec3(0.20, 0.44, 0.31) * rim * 0.45 + vec3(0.045, 0.075, 0.06) * tilt;
  vec3 light = uBase * (1.0 - vec3(0.44, 0.36, 0.40) * smoothstep(0.02, 0.9, tilt) * (1.0 - 0.6 * shine)) - vec3(0.13, 0.08, 0.11) * rim + shine * 0.12;
  vec3 c = mix(uBase, mix(light, dark, uDark), uSheen);
  float shade = (1.0 - cover) * exp(min(h, 0.0) * 26.0) * 0.34 * uSheen;     // a soft shadow on the page
  o = vec4(clamp(c, 0.0, 1.0) * cover, cover + shade);
}`;

let tool = null;
function make() {
  const canvas = document.createElement('canvas');
  canvas.setAttribute('aria-hidden', 'true');
  canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;z-index:2147483647;pointer-events:none;display:none';
  canvas.width = canvas.height = 1;
  const gl = canvas.getContext('webgl2', { alpha: true, antialias: false, depth: false, stencil: false, powerPreference: 'high-performance' });
  if (!gl || !(gl.getExtension('EXT_color_buffer_float') || gl.getExtension('EXT_color_buffer_half_float'))) return null;
  const fast = gl.getExtension('KHR_parallel_shader_compile');
  const build = (frag) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, VERT], [gl.FRAGMENT_SHADER, frag]]) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s); }
    gl.bindAttribLocation(p, 0, 'a'); gl.linkProgram(p);
    return p;
  };
  const shape = build(SHAPE), light = build(LIGHT), names = new Map();
  gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
  const map = gl.createTexture(), target = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, map);
  for (const [k, v] of [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const u = (p, name) => { const k = (p === shape ? 's' : 'l') + name; if (!names.has(k)) names.set(k, gl.getUniformLocation(p, name)); return names.get(k); };
  // Waits for the graphics driver without holding up the page
  const ready = new Promise((ok, no) => {
    const look = () => {
      if (gl.isContextLost()) return no(new Error('lost'));
      if (fast && ![shape, light].every((p) => gl.getProgramParameter(p, fast.COMPLETION_STATUS_KHR))) return setTimeout(look, 16);
      return [shape, light].every((p) => gl.getProgramParameter(p, gl.LINK_STATUS)) ? ok() : no(new Error(gl.getProgramInfoLog(shape) || gl.getProgramInfoLog(light) || 'shader'));
    };
    look();
  });
  const t = { canvas, gl, ready, w: 0, h: 0 };
  t.size = (w, h, scale) => {
    canvas.width = t.w = Math.max(1, Math.round(w * scale)); canvas.height = t.h = Math.max(1, Math.round(h * scale));
    const k = Math.min(1, Math.sqrt(300_000 / (w * h)));
    t.mw = Math.max(1, Math.round(w * k)); t.mh = Math.max(1, Math.round(h * k)); t.cw = w; t.ch = h;
    const unit = Math.min(230, Math.max(105, Math.sqrt(w * h) * 0.2));   // the size of a hole, as in the shader
    t.px = (unit * k) / 1.8 / 9;                                        // makes the slope the same at every size
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R16F, t.mw, t.mh, 0, gl.RED, gl.HALF_FLOAT, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, map, 0);
  };
  t.draw = (f) => {
    if (f.solid) { gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clearColor(...f.base, 1); gl.clear(gl.COLOR_BUFFER_BIT); return; }
    gl.bindFramebuffer(gl.FRAMEBUFFER, target); gl.viewport(0, 0, t.mw, t.mh); gl.useProgram(shape);
    gl.uniform2f(u(shape, 'uSize'), t.cw, t.ch); gl.uniform1f(u(shape, 'uIn'), f.in); gl.uniform1f(u(shape, 'uOut'), f.out); gl.uniform1f(u(shape, 'uTime'), f.time); gl.uniform1f(u(shape, 'uSeed'), f.seed);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, t.w, t.h); gl.useProgram(light);
    gl.uniform2f(u(light, 'uTexel'), 1 / t.mw, 1 / t.mh); gl.uniform3f(u(light, 'uBase'), ...f.base); gl.uniform1f(u(light, 'uDark'), f.dark ? 1 : 0); gl.uniform1f(u(light, 'uSheen'), f.sheen); gl.uniform1f(u(light, 'uPx'), t.px); gl.uniform1f(u(light, 'uWide'), 1.8);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  };
  canvas.addEventListener('webglcontextlost', () => { canvas.remove(); if (tool === t) tool = null; });
  document.body.append(canvas);
  return t;
}

export async function warm() {
  tool ??= make();
  if (!tool) return null;
  const t = tool;
  await t.ready;
  if (!t.warmed) { t.warmed = true; t.size(8, 8, 1); t.draw({ in: 0.5, out: -9, time: 0, seed: 1, base: [0, 0, 0], dark: true, sheen: 1 }); }   // the driver finishes its work on a first drawing
  return t;
}

const mix = ([a, b], k) => a + (b - a) * k;
const step = (a, b, v) => { const t = Math.min(1, Math.max(0, (v - a) / (b - a))); return t * t * (3 - 2 * t); };

/** Covers the page, calls `swap` while nothing of it can be seen, then drains away. */
export async function spread(colour, dark, swap) {
  const t = await warm();
  if (!t) return;
  const base = [1, 3, 5].map((i) => parseInt(colour.slice(i, i + 2), 16) / 255), seed = 1 + Math.random() * 40;
  const w = innerWidth, h = innerHeight;
  const sharp = Math.min(devicePixelRatio || 1, 2, Math.sqrt(2_600_000 / (w * h)));
  t.size(w, h, sharp);
  t.draw({ in: -1, out: -9, time: 0, seed, base, dark, sheen: 1 });
  t.canvas.style.display = 'block';
  await new Promise((done) => {
    let clock = 0, last = 0, slow = 0, before = 0, frame = 0, swapped = false, hold = 0;
    const end = () => { cancelAnimationFrame(frame); clearTimeout(limit); document.removeEventListener('visibilitychange', gone); t.canvas.removeEventListener('webglcontextlost', end); done(); };
    const gone = () => document.hidden && end();
    const limit = setTimeout(end, 8000);
    document.addEventListener('visibilitychange', gone); t.canvas.addEventListener('webglcontextlost', end);
    const tick = (now) => {
      frame = requestAnimationFrame(tick);
      const dt = last ? now - last : 16; last = now;
      if (!swapped || hold > 3) {
        clock += Math.min(dt, 34);                       // a late frame slows it down a little instead of making it jump
        slow = dt > 24 ? slow + 1 : Math.max(0, slow - 0.5);
        // Too slow? Try fewer pixels, and go back if that does not help: some screens only show 30 frames a second.
        if (slow > 5 && !before) { before = dt; slow = 0; t.size(w, h, sharp * 0.6); }
        else if (slow > 5 && before > 0) { if (dt > before * 0.85) t.size(w, h, sharp); before = -1; }
      }
      if (clock < COVER) {
        const k = clock / COVER, go = 0.72 * k + 0.28 * k * k;
        t.draw({ in: mix(IN, go), out: -9, time: clock / 1000, seed, base, dark, sheen: 1 - step(0.86, 1, k) });
      } else if (hold < 4) {
        t.draw({ solid: true, base });
        if (hold === 1) { swapped = true; swap(); }     // one frame after the solid one is on screen
        hold += 1;
      } else {
        const k = (clock - COVER) / DRAIN;
        if (k >= 1) { end(); return; }
        t.draw({ in: 9, out: mix(OUT, 0.8 * k + 0.2 * k * k), time: clock / 1000, seed, base, dark, sheen: step(0, 0.14, k) });
      }
    };
    frame = requestAnimationFrame(tick);
  });
  t.canvas.style.display = 'none';
  if (!t.gl.isContextLost()) t.size(1, 1, 1);           // gives the memory back
}
