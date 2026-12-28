/* Dynamic rotating crystal Dot head. WebGL2 with a canvas2D fallback. */
const SHAPES = ["robot", "star", "orb", "droplet", "crystal", "cloud"];

function hexRgb(hex) {
  const h = String(hex || "#0C48FF").replace("#", "");
  const n = h.length === 3 ? h.split("").map((c) => c + c).join("") : h.padEnd(6, "0").slice(0, 6);
  return [parseInt(n.slice(0, 2), 16) / 255, parseInt(n.slice(2, 4), 16) / 255, parseInt(n.slice(4, 6), 16) / 255];
}
function dprOf() { return Math.min(3, Math.max(1, window.devicePixelRatio || 1)); }
function normShape(shape) { return SHAPES.includes(shape) ? shape : "crystal"; }

function pushTri(pos, nrm, a, b, c) {
  const ux = b[0] - a[0], uy = b[1] - a[1], uz = b[2] - a[2];
  const vx = c[0] - a[0], vy = c[1] - a[1], vz = c[2] - a[2];
  let nx = uy * vz - uz * vy, ny = uz * vx - ux * vz, nz = ux * vy - uy * vx;
  const len = Math.hypot(nx, ny, nz) || 1;
  nx /= len; ny /= len; nz /= len;
  [a, b, c].forEach((p) => { pos.push(p[0], p[1], p[2]); nrm.push(nx, ny, nz); });
}
function subdivide(verts, faces, depth) {
  let v = verts, f = faces;
  for (let d = 0; d < depth; d++) {
    const mid = new Map();
    const next = [];
    const get = (i, j) => {
      const key = i < j ? i + ":" + j : j + ":" + i;
      if (mid.has(key)) return mid.get(key);
      const a = v[i], b = v[j];
      const p = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2];
      const len = Math.hypot(p[0], p[1], p[2]) || 1;
      v = v.concat([[p[0] / len, p[1] / len, p[2] / len]]);
      mid.set(key, v.length - 1);
      return v.length - 1;
    };
    f.forEach(([a, b, c]) => {
      const ab = get(a, b), bc = get(b, c), ca = get(c, a);
      next.push([a, ab, ca], [b, bc, ab], [c, ca, bc], [ab, bc, ca]);
    });
    f = next;
  }
  return { verts: v, faces: f };
}
function meshFrom(verts, faces, scale) {
  const pos = [], nrm = [];
  faces.forEach(([a, b, c]) => {
    pushTri(pos, nrm, verts[a].map((n) => n * scale[0]), verts[b].map((n, i) => n * scale[i]), verts[c].map((n, i) => n * scale[i]));
  });
  return { pos: new Float32Array(pos), nrm: new Float32Array(nrm), count: pos.length / 3 };
}
function icosa() {
  const t = (1 + Math.sqrt(5)) / 2;
  const verts = [[-1, t, 0], [1, t, 0], [-1, -t, 0], [1, -t, 0], [0, -1, t], [0, 1, t], [0, -1, -t], [0, 1, -t], [t, 0, -1], [t, 0, 1], [-t, 0, -1], [-t, 0, 1]].map((p) => {
    const l = Math.hypot(p[0], p[1], p[2]); return [p[0] / l, p[1] / l, p[2] / l];
  });
  const faces = [[0, 11, 5], [0, 5, 1], [0, 1, 7], [0, 7, 10], [0, 10, 11], [1, 5, 9], [5, 11, 4], [11, 10, 2], [10, 7, 6], [7, 1, 8], [3, 9, 4], [3, 4, 2], [3, 2, 6], [3, 6, 8], [3, 8, 9], [4, 9, 5], [2, 4, 11], [6, 2, 10], [8, 6, 7], [9, 8, 1]];
  return { verts, faces };
}
function octa() {
  return { verts: [[1, 0, 0], [-1, 0, 0], [0, 1, 0], [0, -1, 0], [0, 0, 1], [0, 0, -1]], faces: [[0, 2, 4], [2, 1, 4], [1, 3, 4], [3, 0, 4], [2, 0, 5], [1, 2, 5], [3, 1, 5], [0, 3, 5]] };
}
function sphereMesh(seg, scale, warp) {
  const verts = [], faces = [];
  for (let y = 0; y <= seg; y++) {
    const v = y / seg, phi = v * Math.PI;
    for (let x = 0; x <= seg; x++) {
      const u = x / seg, th = u * Math.PI * 2;
      let px = Math.sin(phi) * Math.cos(th), py = Math.cos(phi), pz = Math.sin(phi) * Math.sin(th);
      if (warp) {
        const w = 1 + 0.16 * Math.sin(3 * th + 1.2) * Math.sin(2 * phi) + 0.08 * Math.cos(5 * th);
        px *= w; pz *= w; py *= 1.08;
      }
      verts.push([px, py, pz]);
    }
  }
  for (let y = 0; y < seg; y++) for (let x = 0; x < seg; x++) {
    const a = y * (seg + 1) + x, b = a + seg + 1;
    faces.push([a, b, a + 1], [b, b + 1, a + 1]);
  }
  return meshFrom(verts, faces, scale);
}
function torusMesh(rad, tube, seg) {
  const verts = [], faces = [];
  for (let i = 0; i <= seg; i++) {
    const u = (i / seg) * Math.PI * 2;
    for (let j = 0; j <= seg; j++) {
      const v = (j / seg) * Math.PI * 2;
      verts.push([(rad + tube * Math.cos(v)) * Math.cos(u), tube * Math.sin(v), (rad + tube * Math.cos(v)) * Math.sin(u)]);
    }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < seg; j++) {
    const a = i * (seg + 1) + j, b = a + seg + 1;
    faces.push([a, b, a + 1], [b, b + 1, a + 1]);
  }
  return meshFrom(verts, faces, [1, 1, 1]);
}
function knotMesh() {
  const verts = [], faces = [], seg = 48, tube = 10;
  for (let i = 0; i <= seg; i++) {
    const t = (i / seg) * Math.PI * 2;
    const cx = Math.sin(t) + 2 * Math.sin(2 * t), cy = Math.cos(t) - 2 * Math.cos(2 * t), cz = -Math.sin(3 * t);
    const tx = Math.cos(t) + 4 * Math.cos(2 * t), ty = -Math.sin(t) + 4 * Math.sin(2 * t), tz = -3 * Math.cos(3 * t);
    const tl = Math.hypot(tx, ty, tz) || 1;
    const nx = -ty / tl, ny = tx / tl, nz = 0.15;
    const nl = Math.hypot(nx, ny, nz) || 1;
    const bx = (ty * nz - tz * ny), by = (tz * nx - tx * nz), bz = (tx * ny - ty * nx);
    const bl = Math.hypot(bx, by, bz) || 1;
    for (let j = 0; j <= tube; j++) {
      const v = (j / tube) * Math.PI * 2, r = 0.28;
      verts.push([
        cx * 0.28 + r * (Math.cos(v) * nx / nl + Math.sin(v) * bx / bl),
        cy * 0.28 + r * (Math.cos(v) * ny / nl + Math.sin(v) * by / bl),
        cz * 0.28 + r * (Math.cos(v) * nz / nl + Math.sin(v) * bz / bl)
      ]);
    }
  }
  for (let i = 0; i < seg; i++) for (let j = 0; j < tube; j++) {
    const a = i * (tube + 1) + j, b = a + tube + 1;
    faces.push([a, b, a + 1], [b, b + 1, a + 1]);
  }
  return meshFrom(verts, faces, [1, 1, 1]);
}
function geometry(shape) {
  const kind = normShape(shape);
  if (kind === "orb") return sphereMesh(22, [0.92, 0.92, 0.92], false);
  if (kind === "robot") return sphereMesh(20, [0.86, 1.02, 0.86], true);
  if (kind === "cloud") return torusMesh(0.62, 0.28, 28);
  if (kind === "droplet") return knotMesh();
  if (kind === "star") {
    const o = octa();
    return meshFrom(o.verts, o.faces, [0.95, 1.15, 0.95]);
  }
  const ico = subdivide(icosa().verts, icosa().faces, 1);
  return meshFrom(ico.verts, ico.faces, [1, 1, 1]);
}

const VS = `#version 300 es
in vec3 aPos; in vec3 aNrm;
uniform mat4 uMVP; uniform mat4 uModel;
out vec3 vN; out vec3 vP;
void main(){
  vec4 p = uModel * vec4(aPos, 1.0);
  vP = p.xyz; vN = mat3(uModel) * aNrm;
  gl_Position = uMVP * vec4(aPos, 1.0);
}`;
const FS = `#version 300 es
precision highp float;
in vec3 vN; in vec3 vP;
uniform vec3 uColor; uniform vec3 uEye;
out vec4 outColor;
void main(){
  vec3 n = normalize(vN);
  vec3 v = normalize(uEye - vP);
  vec3 l = normalize(vec3(0.45, 0.85, 0.55));
  float fres = pow(1.0 - max(dot(n, v), 0.0), 2.4);
  float spec = pow(max(dot(reflect(-l, n), v), 0.0), 36.0);
  float diff = max(dot(n, l), 0.0);
  vec3 ice = mix(uColor, vec3(0.90, 0.96, 1.0), 0.34);
  vec3 col = ice * (0.30 + 0.55 * diff) + vec3(1.0) * spec * 1.28 + ice * fres * 1.18 + vec3(0.92, 0.97, 1.0) * fres * 0.42;
  float alpha = 0.44 + fres * 0.54 + spec * 0.26;
  outColor = vec4(col, clamp(alpha, 0.28, 0.92));
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src); gl.compileShader(s);
  return s;
}
function makeProgram(gl) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VS));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, FS));
  gl.linkProgram(p);
  return p;
}
function mul(a, b) {
  const o = new Float32Array(16);
  for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
    o[i * 4 + j] = a[j] * b[i * 4] + a[4 + j] * b[i * 4 + 1] + a[8 + j] * b[i * 4 + 2] + a[12 + j] * b[i * 4 + 3];
  }
  return o;
}
function ident() { return new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]); }
function persp(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2), nf = 1 / (near - far);
  return new Float32Array([f / aspect, 0, 0, 0, 0, f, 0, 0, 0, 0, (far + near) * nf, -1, 0, 0, 2 * far * near * nf, 0]);
}
function rotXY(rx, ry) {
  const cx = Math.cos(rx), sx = Math.sin(rx), cy = Math.cos(ry), sy = Math.sin(ry);
  const rxm = new Float32Array([1, 0, 0, 0, 0, cx, sx, 0, 0, -sx, cx, 0, 0, 0, 0, 1]);
  const rym = new Float32Array([cy, 0, -sy, 0, 0, 1, 0, 0, sy, 0, cy, 0, 0, 0, 0, 1]);
  return mul(rym, rxm);
}

function createGL(canvas) {
  const gl = canvas.getContext("webgl2", { alpha: true, antialias: true, premultipliedAlpha: false, preserveDrawingBuffer: true });
  if (!gl) return null;
  const prog = makeProgram(gl);
  const bufP = gl.createBuffer(), bufN = gl.createBuffer();
  return { gl, prog, bufP, bufN, bufP2: gl.createBuffer(), bufN2: gl.createBuffer(), mesh: null, core: null, shape: "" };
}
function drawGL(state, canvas, shape, color, rx, ry, scale) {
  const { gl, prog, bufP, bufN } = state;
  const dpr = dprOf();
  const w = Math.max(1, Math.round((canvas.clientWidth || canvas.width || 64) * dpr));
  const h = Math.max(1, Math.round((canvas.clientHeight || canvas.height || 64) * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  gl.viewport(0, 0, w, h);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  gl.enable(gl.DEPTH_TEST);
  gl.enable(gl.BLEND);
  gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
  if (state.shape !== shape) {
    state.mesh = geometry(shape);
    state.shape = shape;
    gl.bindBuffer(gl.ARRAY_BUFFER, bufP);
    gl.bufferData(gl.ARRAY_BUFFER, state.mesh.pos, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ARRAY_BUFFER, bufN);
    gl.bufferData(gl.ARRAY_BUFFER, state.mesh.nrm, gl.STATIC_DRAW);
  }
  gl.useProgram(prog);
  const model = rotXY(rx, ry);
  const proj = persp(0.9, w / h, 0.1, 20);
  const view = ident(); view[14] = -3.15;
  const mvp = mul(proj, mul(view, model));
  gl.uniformMatrix4fv(gl.getUniformLocation(prog, "uMVP"), false, mvp);
  gl.uniformMatrix4fv(gl.getUniformLocation(prog, "uModel"), false, model);
  const rgb = hexRgb(color);
  gl.uniform3f(gl.getUniformLocation(prog, "uColor"), rgb[0], rgb[1], rgb[2]);
  gl.uniform3f(gl.getUniformLocation(prog, "uEye"), 0, 0, 3.15);
  const locP = gl.getAttribLocation(prog, "aPos"), locN = gl.getAttribLocation(prog, "aNrm");
  gl.bindBuffer(gl.ARRAY_BUFFER, bufP);
  gl.enableVertexAttribArray(locP);
  gl.vertexAttribPointer(locP, 3, gl.FLOAT, false, 0, 0);
  gl.bindBuffer(gl.ARRAY_BUFFER, bufN);
  gl.enableVertexAttribArray(locN);
  gl.vertexAttribPointer(locN, 3, gl.FLOAT, false, 0, 0);
  gl.drawArrays(gl.TRIANGLES, 0, state.mesh.count);
  if (shape === "orb" || shape === "robot") {
    if (!state.core) {
      state.core = geometry("crystal");
      gl.bindBuffer(gl.ARRAY_BUFFER, state.bufP2);
      gl.bufferData(gl.ARRAY_BUFFER, state.core.pos, gl.STATIC_DRAW);
      gl.bindBuffer(gl.ARRAY_BUFFER, state.bufN2);
      gl.bufferData(gl.ARRAY_BUFFER, state.core.nrm, gl.STATIC_DRAW);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, state.bufP2);
    gl.vertexAttribPointer(locP, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, state.bufN2);
    gl.vertexAttribPointer(locN, 3, gl.FLOAT, false, 0, 0);
    const small = rotXY(rx * 0.6, ry * 1.3);
    const mvp2 = mul(proj, mul(view, small));
    gl.uniformMatrix4fv(gl.getUniformLocation(prog, "uMVP"), false, mvp2);
    gl.uniformMatrix4fv(gl.getUniformLocation(prog, "uModel"), false, small);
    gl.drawArrays(gl.TRIANGLES, 0, Math.min(state.core.count, 180));
  }
  void scale;
}

function draw2D(canvas, shape, color, rx, ry) {
  const dpr = dprOf();
  const w = Math.max(1, Math.round((canvas.clientWidth || 64) * dpr));
  const h = Math.max(1, Math.round((canvas.clientHeight || 64) * dpr));
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  const ctx = canvas.getContext("2d");
  if (!ctx) return;
  ctx.clearRect(0, 0, w, h);
  const rgb = hexRgb(color);
  const cx = w / 2, cy = h / 2 + Math.sin(rx) * h * 0.03;
  const rad = Math.min(w, h) * 0.34;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(ry);
  const g = ctx.createRadialGradient(-rad * 0.3, -rad * 0.35, rad * 0.1, 0, 0, rad);
  g.addColorStop(0, "rgba(255,255,255,0.98)");
  g.addColorStop(0.35, "rgba(" + Math.round(rgb[0] * 255) + "," + Math.round(rgb[1] * 255) + "," + Math.round(rgb[2] * 255) + ",0.78)");
  g.addColorStop(1, "rgba(" + Math.round(rgb[0] * 180) + "," + Math.round(rgb[1] * 180) + "," + Math.round(rgb[2] * 220) + ",0.18)");
  ctx.fillStyle = g;
  ctx.beginPath();
  if (shape === "cloud") ctx.ellipse(0, 0, rad * 1.05, rad * 0.62, 0, 0, Math.PI * 2);
  else if (shape === "star") { ctx.moveTo(0, -rad); ctx.lineTo(rad * 0.7, 0); ctx.lineTo(0, rad); ctx.lineTo(-rad * 0.7, 0); ctx.closePath(); }
  else ctx.ellipse(0, 0, rad * (shape === "droplet" ? 0.78 : 1), rad * (shape === "droplet" ? 1.05 : 0.92), 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.88)";
  ctx.lineWidth = Math.max(1, dpr);
  ctx.stroke();
  ctx.restore();
}

let sharedThumb = null;
function thumbState() {
  if (sharedThumb) return sharedThumb;
  const canvas = document.createElement("canvas");
  canvas.width = 192; canvas.height = 192;
  sharedThumb = { canvas, gl: createGL(canvas) };
  return sharedThumb;
}

export function paintDotThumb(canvas, shape, color) {
  if (!canvas) return;
  const css = Math.max(canvas.clientWidth || 47, 47);
  canvas.style.width = css + "px";
  canvas.style.height = css + "px";
  const state = thumbState();
  if (state.gl) {
    state.canvas.width = Math.round(css * dprOf());
    state.canvas.height = Math.round(css * dprOf());
    drawGL(state.gl, state.canvas, normShape(shape), color || "#0C48FF", 0.45, 0.7, 1);
    const ctx = canvas.getContext("2d");
    canvas.width = state.canvas.width;
    canvas.height = state.canvas.height;
    if (ctx) ctx.drawImage(state.canvas, 0, 0);
  } else draw2D(canvas, normShape(shape), color || "#0C48FF", 0.4, 0.6);
  canvas.dataset.shape = normShape(shape);
  canvas.dataset.color = color || "#0C48FF";
}

export function mountDot3D(host, opts) {
  if (!host) return null;
  const canvas = document.createElement("canvas");
  canvas.className = (opts && opts.className) || "nda-dot-3d";
  if (opts && opts.hero) canvas.setAttribute("data-dot-hero", "1");
  if (opts && opts.preview) canvas.setAttribute("data-preview", "1");
  canvas.setAttribute("aria-hidden", "true");
  host.replaceChildren(canvas);
  const state = {
    shape: normShape(opts && opts.shape),
    color: (opts && opts.color) || "#0C48FF",
    rx: 0.35, ry: 0.2, drag: false, lx: 0, ly: 0,
    visible: true, raf: 0, gl: createGL(canvas), t0: performance.now()
  };
  canvas.dataset.shape = state.shape;
  canvas.dataset.color = state.color;
  const paint = (now) => {
    const t = (now - state.t0) / 1000;
    const breath = 0.08 * Math.sin(t * 1.4);
    const rx = state.rx + breath;
    const ry = state.ry + (state.drag ? 0 : t * 0.55);
    if (state.gl) drawGL(state.gl, canvas, state.shape, state.color, rx, ry, 1);
    else draw2D(canvas, state.shape, state.color, rx, ry);
    canvas.dataset.angle = ry.toFixed(3);
  };
  const loop = (now) => {
    if (!canvas.isConnected) return;
    if (state.visible) paint(now);
    state.raf = requestAnimationFrame(loop);
  };
  const io = new IntersectionObserver((entries) => {
    state.visible = entries.some((e) => e.isIntersecting);
  }, { threshold: 0.05 });
  io.observe(canvas);
  const down = (e) => { state.drag = true; state.lx = e.clientX; state.ly = e.clientY; canvas.setPointerCapture && canvas.setPointerCapture(e.pointerId); };
  const move = (e) => {
    if (!state.drag) return;
    state.ry += (e.clientX - state.lx) * 0.01;
    state.rx += (e.clientY - state.ly) * 0.01;
    state.lx = e.clientX; state.ly = e.clientY;
  };
  const up = () => { state.drag = false; };
  canvas.addEventListener("pointerdown", down);
  canvas.addEventListener("pointermove", move);
  canvas.addEventListener("pointerup", up);
  canvas.addEventListener("pointercancel", up);
  state.raf = requestAnimationFrame(loop);
  return {
    canvas,
    setShape(shape) { state.shape = normShape(shape); canvas.dataset.shape = state.shape; if (state.gl) state.gl.shape = ""; },
    setColor(color) { state.color = color || "#0C48FF"; canvas.dataset.color = state.color; },
    destroy() { cancelAnimationFrame(state.raf); io.disconnect(); canvas.remove(); }
  };
}

export function mountDotList(root) {
  if (!root) return;
  const paint = () => {
    root.querySelectorAll("canvas[data-dot-thumb]").forEach((c) => {
      paintDotThumb(c, c.getAttribute("data-shape"), c.getAttribute("data-color"));
    });
  };
  paint();
  requestAnimationFrame(paint);
}
