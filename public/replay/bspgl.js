/*
 * WebGL2 renderer for the state-demo viewer.
 *
 * This is the "real 3D" path: BSP v46 world geometry with .m32 textures and
 * per-face lightmaps, depth buffering, and simple depth-tested actor boxes.
 * Map/asset decoding stays in bsp.js/m32.js/pak.js; this file only uploads
 * and draws. No external engine code or assets are bundled.
 */
(function (root, factory) {
  if (typeof module === "object" && module.exports) {
    module.exports = factory();
  } else {
    root.SofGl = factory();
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  "use strict";

  const SURF = {
    SKY: 0x4,
    WARP: 0x8,
    TRANS33: 0x10,
    TRANS66: 0x20,
    FLOWING: 0x40,
    NODRAW: 0x80,
  };

  const ATLAS_SIZE = 1024;
  const MAX_ATLASES = 8;
  const SKY_TEX_ORDER = [0, 2, 1, 3, 4, 5];

  const LIGHT_DIR = (() => {
    const v = [0.35, 0.68, 0.64];
    const n = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / n, v[1] / n, v[2] / n];
  })();

  class RendererError extends Error {
    constructor(message) {
      super(message);
      this.name = "RendererError";
    }
  }

  // ---------------------------------------------------------------------
  // Matrices (column-major, WebGL order).
  // ---------------------------------------------------------------------
  function mat4() {
    return new Float32Array(16);
  }

  function perspective(out, fovY, aspect, near, far) {
    const f = 1 / Math.tan(fovY / 2);
    out.fill(0);
    out[0] = f / aspect;
    out[5] = f;
    out[10] = (far + near) / (near - far);
    out[11] = -1;
    out[14] = (2 * far * near) / (near - far);
    return out;
  }

  function viewMatrixFromBasis(out, basis) {
    const { eye, right, up, forward } = basis;
    out[0] = right[0];
    out[1] = up[0];
    out[2] = -forward[0];
    out[3] = 0;
    out[4] = right[1];
    out[5] = up[1];
    out[6] = -forward[1];
    out[7] = 0;
    out[8] = right[2];
    out[9] = up[2];
    out[10] = -forward[2];
    out[11] = 0;
    out[12] = -(right[0] * eye[0] + right[1] * eye[1] + right[2] * eye[2]);
    out[13] = -(up[0] * eye[0] + up[1] * eye[1] + up[2] * eye[2]);
    out[14] = forward[0] * eye[0] + forward[1] * eye[1] + forward[2] * eye[2];
    out[15] = 1;
    return out;
  }

  function multiply(out, a, b) {
    for (let col = 0; col < 4; col++) {
      for (let row = 0; row < 4; row++) {
        out[col * 4 + row] =
          a[row] * b[col * 4] +
          a[4 + row] * b[col * 4 + 1] +
          a[8 + row] * b[col * 4 + 2] +
          a[12 + row] * b[col * 4 + 3];
      }
    }
    return out;
  }

  function diskMatrix(out, x, y, z, radius, angle) {
    const c = Math.cos(angle);
    const s = Math.sin(angle);
    out.fill(0);
    out[0] = c * radius;
    out[1] = s * radius;
    out[4] = -s * radius;
    out[5] = c * radius;
    out[10] = 1;
    out[12] = x;
    out[13] = y;
    out[14] = z;
    out[15] = 1;
    return out;
  }

  function cameraBasis(eye, angles, fov) {
    const deg = Math.PI / 180;
    const pitch = (angles[0] || 0) * deg;
    const yaw = (angles[1] || 0) * deg;
    const roll = (angles[2] || 0) * deg;
    const cp = Math.cos(pitch);
    const sp = Math.sin(pitch);
    const cy = Math.cos(yaw);
    const sy = Math.sin(yaw);
    const cr = Math.cos(roll);
    const sr = Math.sin(roll);
    return {
      eye,
      fov: Math.min(170, Math.max(30, fov || 90)),
      forward: [cp * cy, cp * sy, -sp],
      right: [-sr * sp * cy + cr * sy, -sr * sp * sy - cr * cy, -sr * cp],
      up: [cr * sp * cy + sr * sy, cr * sp * sy - sr * cy, cr * cp],
    };
  }

  // ---------------------------------------------------------------------
  // Geometry helpers. The dummy actors and gore pieces are built entirely
  // from these primitives; no game model or art asset is used.
  // ---------------------------------------------------------------------
  function addVertex(out, p, n, shade) {
    out.push(p[0], p[1], p[2], n[0], n[1], n[2], shade);
  }

  function faceNormal(a, b, c) {
    const ux = b[0] - a[0];
    const uy = b[1] - a[1];
    const uz = b[2] - a[2];
    const vx = c[0] - a[0];
    const vy = c[1] - a[1];
    const vz = c[2] - a[2];
    let nx = uy * vz - uz * vy;
    let ny = uz * vx - ux * vz;
    let nz = ux * vy - uy * vx;
    const len = Math.hypot(nx, ny, nz);
    if (len < 1e-6) return [0, 0, 1];
    nx /= len;
    ny /= len;
    nz /= len;
    return [nx, ny, nz];
  }

  function addTri(out, a, b, c, shade) {
    const n = faceNormal(a, b, c);
    addVertex(out, a, n, shade);
    addVertex(out, b, n, shade);
    addVertex(out, c, n, shade);
  }

  function addQuad(out, a, b, c, d, shade) {
    addTri(out, a, b, c, shade);
    addTri(out, a, c, d, shade);
  }

  function boxMesh() {
    const out = [];
    const x = 0.5;
    const y = 0.5;
    const z = 0.5;
    const p = [
      [-x, -y, -z],
      [x, -y, -z],
      [x, y, -z],
      [-x, y, -z],
      [-x, -y, z],
      [x, -y, z],
      [x, y, z],
      [-x, y, z],
    ];
    const faces = [
      [4, 5, 6, 7],
      [1, 0, 3, 2],
      [5, 1, 2, 6],
      [0, 4, 7, 3],
      [7, 6, 2, 3],
      [0, 1, 5, 4],
    ];
    for (const [a, b, c, d] of faces) addQuad(out, p[a], p[b], p[c], p[d], 1);
    return new Float32Array(out);
  }

  function tubeMesh(segments, topRadius, bottomRadius) {
    const out = [];
    const ring = (z, radius) => {
      const points = [];
      for (let i = 0; i < segments; i++) {
        const angle = (i / segments) * Math.PI * 2;
        points.push([Math.cos(angle) * radius, Math.sin(angle) * radius, z]);
      }
      return points;
    };
    const top = ring(0, topRadius);
    const bottom = ring(-1, bottomRadius);
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      addQuad(out, top[i], top[j], bottom[j], bottom[i], 1);
    }
    const topCenter = [0, 0, 0];
    const bottomCenter = [0, 0, -1];
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      addTri(out, topCenter, top[i], top[j], 1);
      addTri(out, bottomCenter, bottom[j], bottom[i], 1);
    }
    return new Float32Array(out);
  }

  function torsoMesh(segments) {
    const out = [];
    const rings = [
      { z: -0.5, rx: 0.42, ry: 0.42 },
      { z: -0.15, rx: 0.38, ry: 0.38 },
      { z: 0.2, rx: 0.5, ry: 0.46 },
      { z: 0.5, rx: 0.55, ry: 0.48 },
    ];
    const points = rings.map((ring) => {
      const list = [];
      for (let i = 0; i < segments; i++) {
        const angle = (i / segments) * Math.PI * 2;
        list.push([
          Math.cos(angle) * ring.rx,
          Math.sin(angle) * ring.ry,
          ring.z,
        ]);
      }
      return list;
    });
    for (let r = 0; r < rings.length - 1; r++) {
      const lower = points[r];
      const upper = points[r + 1];
      for (let i = 0; i < segments; i++) {
        const j = (i + 1) % segments;
        addQuad(out, lower[i], lower[j], upper[j], upper[i], 1);
      }
    }
    const bottomCenter = [0, 0, rings[0].z];
    const topCenter = [0, 0, rings[rings.length - 1].z];
    const bottom = points[0];
    const top = points[points.length - 1];
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      addTri(out, bottomCenter, bottom[j], bottom[i], 1);
      addTri(out, topCenter, top[i], top[j], 1);
    }
    return new Float32Array(out);
  }

  function headMesh(latSegments, lonSegments) {
    const out = [];
    const rings = [];
    for (let lat = 1; lat < latSegments; lat++) {
      const phi = -Math.PI / 2 + (lat / latSegments) * Math.PI;
      const radius = Math.cos(phi);
      const z = Math.sin(phi);
      const ring = [];
      for (let lon = 0; lon < lonSegments; lon++) {
        const angle = (lon / lonSegments) * Math.PI * 2;
        ring.push([
          Math.cos(angle) * radius,
          Math.sin(angle) * radius,
          z,
        ]);
      }
      rings.push(ring);
    }
    const bottom = [0, 0, -1];
    const top = [0, 0, 1];
    for (let i = 0; i < lonSegments; i++) {
      const j = (i + 1) % lonSegments;
      addTri(out, bottom, rings[0][j], rings[0][i], 1);
      addTri(out, top, rings[rings.length - 1][i], rings[rings.length - 1][j], 1);
    }
    for (let r = 0; r < rings.length - 1; r++) {
      const lower = rings[r];
      const upper = rings[r + 1];
      for (let i = 0; i < lonSegments; i++) {
        const j = (i + 1) % lonSegments;
        addQuad(out, lower[i], lower[j], upper[j], upper[i], 1);
      }
    }
    return new Float32Array(out);
  }

  function diskMesh(segments) {
    const out = [];
    const center = [0, 0, 0];
    const ring = [];
    for (let i = 0; i < segments; i++) {
      const angle = (i / segments) * Math.PI * 2;
      ring.push([Math.cos(angle), Math.sin(angle), 0]);
    }
    for (let i = 0; i < segments; i++) {
      const j = (i + 1) % segments;
      addTri(out, center, ring[i], ring[j], 1);
    }
    return new Float32Array(out);
  }

  function skyboxGeometry(scale) {
    // Quake II's st_to_vec table: six quads in the order rt, bk, lf, ft, up,
    // dn. The texture order used by the renderer is {0,2,1,3,4,5}.
    const stToVec = [
      [3, -1, 2],
      [-3, 1, 2],
      [1, 3, 2],
      [-1, -3, 2],
      [-2, -1, 3],
      [2, -1, -3],
    ];
    const corners = [
      [-1, -1],
      [-1, 1],
      [1, 1],
      [1, -1],
    ];
    const out = [];
    for (let axis = 0; axis < 6; axis++) {
      for (const tri of [
        [0, 1, 2],
        [0, 2, 3],
      ]) {
        for (const ci of tri) {
          const [s, t] = corners[ci];
          const b = [s * scale, t * scale, scale];
          const v = [0, 0, 0];
          for (let j = 0; j < 3; j++) {
            const k = stToVec[axis][j];
            v[j] = k < 0 ? -b[-k - 1] : b[k - 1];
          }
          out.push(v[0], v[1], v[2], (s + 1) * 0.5, 1 - (t + 1) * 0.5);
        }
      }
    }
    return new Float32Array(out);
  }

  function styleRgb(face) {
    const style = face.style;
    if (style.hue == null) return [0.62, 0.62, 0.62];
    const h = style.hue / 360;
    const s = style.sat / 100;
    const l = style.light / 100;
    const q = l < 0.5 ? l * (1 + s) : l + s - l * s;
    const p = 2 * l - q;
    const channel = (t) => {
      if (t < 0) t += 1;
      if (t > 1) t -= 1;
      if (t < 1 / 6) return p + (q - p) * 6 * t;
      if (t < 1 / 2) return q;
      if (t < 2 / 3) return p + (q - p) * (2 / 3 - t) * 6;
      return p;
    };
    return [
      channel(h + 1 / 3) * 0.95,
      channel(h) * 0.95,
      channel(h - 1 / 3) * 0.95,
    ];
  }

  // ---------------------------------------------------------------------
  // Shaders.
  // ---------------------------------------------------------------------
  const WORLD_VS = `#version 300 es
in vec3 a_pos;
in vec2 a_uv;
in vec2 a_lmuv;
uniform mat4 u_mvp;
out vec2 v_uv;
out vec2 v_lmuv;
void main() {
  v_uv = a_uv;
  v_lmuv = a_lmuv;
  gl_Position = u_mvp * vec4(a_pos, 1.0);
}`;

  const WORLD_FS = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform sampler2D u_lm;
uniform vec3 u_tint;
uniform vec4 u_color;
uniform vec2 u_scroll;
uniform float u_time;
uniform float u_overbright;
uniform float u_alphaTest;
in vec2 v_uv;
in vec2 v_lmuv;
out vec4 outColor;
void main() {
  vec4 tex = texture(u_tex, v_uv + u_scroll * u_time);
  if (tex.a < u_alphaTest)
    discard;
  vec3 lm = texture(u_lm, v_lmuv).rgb;
  vec3 lit = tex.rgb * u_tint * (lm * u_overbright + 0.055);
  outColor = vec4(pow(max(lit, vec3(0.0)), vec3(0.92)), tex.a * u_color.a);
}`;

  const SKY_VS = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

  const SKY_FS = `#version 300 es
precision highp float;
in vec2 v_uv;
out vec4 outColor;
void main() {
  vec3 top = vec3(0.035, 0.055, 0.10);
  vec3 horizon = vec3(0.20, 0.23, 0.28);
  vec3 low = vec3(0.07, 0.075, 0.09);
  float h = v_uv.y;
  vec3 c = mix(low, horizon, smoothstep(0.0, 0.55, h));
  c = mix(c, top, smoothstep(0.55, 1.0, h));
  outColor = vec4(c, 1.0);
}`;

  const ACTOR_VS = `#version 300 es
in vec3 a_pos;
in vec3 a_normal;
in float a_shade;
uniform mat4 u_mvp;
uniform mat4 u_model;
out vec3 v_normal;
out float v_shade;
void main() {
  vec4 world = u_model * vec4(a_pos, 1.0);
  v_normal = mat3(u_model) * a_normal;
  v_shade = a_shade;
  gl_Position = u_mvp * world;
}`;

  const SKYBOX_VS = `#version 300 es
in vec3 a_pos;
in vec2 a_uv;
uniform mat4 u_vp;
uniform vec3 u_eye;
out vec2 v_uv;
void main() {
  v_uv = a_uv;
  gl_Position = u_vp * vec4(a_pos + u_eye, 1.0);
}`;

  const SKYBOX_FS = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
in vec2 v_uv;
out vec4 outColor;
void main() {
  outColor = texture(u_tex, v_uv);
}`;

  const ACTOR_FS = `#version 300 es
precision highp float;
uniform vec3 u_color;
uniform vec3 u_light;
uniform float u_alpha;
in vec3 v_normal;
in float v_shade;
out vec4 outColor;
void main() {
  vec3 n = normalize(v_normal);
  float d = 0.48 + 0.52 * abs(dot(n, normalize(u_light)));
  outColor = vec4(u_color * d * v_shade, u_alpha);
}`;

  const PARTICLE_VS = `#version 300 es
in vec3 a_pos;
in float a_size;
in vec4 a_color;
uniform mat4 u_mvp;
uniform float u_pixelScale;
out vec4 v_color;
void main() {
  vec4 clip = u_mvp * vec4(a_pos, 1.0);
  gl_Position = clip;
  gl_PointSize = clamp(a_size * u_pixelScale / max(0.001, clip.w), 1.0, 96.0);
  v_color = a_color;
}`;

  const PARTICLE_FS = `#version 300 es
precision highp float;
in vec4 v_color;
out vec4 outColor;
void main() {
  vec2 d = gl_PointCoord - vec2(0.5);
  float r2 = dot(d, d);
  if (r2 > 0.25) discard;
  float alpha = v_color.a * (1.0 - smoothstep(0.02, 0.25, r2));
  outColor = vec4(v_color.rgb, alpha);
}`;

  function compile(gl, type, source) {
    const shader = gl.createShader(type);
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      const log = gl.getShaderInfoLog(shader);
      gl.deleteShader(shader);
      throw new RendererError(`shader compile failed: ${log}`);
    }
    return shader;
  }

  function program(gl, vs, fs) {
    const p = gl.createProgram();
    const v = compile(gl, gl.VERTEX_SHADER, vs);
    const f = compile(gl, gl.FRAGMENT_SHADER, fs);
    gl.attachShader(p, v);
    gl.attachShader(p, f);
    gl.linkProgram(p);
    gl.deleteShader(v);
    gl.deleteShader(f);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
      const log = gl.getProgramInfoLog(p);
      gl.deleteProgram(p);
      throw new RendererError(`program link failed: ${log}`);
    }
    const uniforms = {};
    const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(p, i);
      uniforms[info.name] = gl.getUniformLocation(p, info.name);
    }
    return { program: p, uniforms };
  }

  // ---------------------------------------------------------------------
  // Renderer.
  // ---------------------------------------------------------------------
  function create(canvas) {
    const gl = canvas.getContext("webgl2", {
      alpha: false,
      antialias: true,
      depth: true,
      powerPreference: "high-performance",
    });
    if (!gl) return null;
    const aniso = gl.getExtension("EXT_texture_filter_anisotropic");
    const maxAniso = aniso
      ? Math.min(8, gl.getParameter(aniso.MAX_TEXTURE_MAX_ANISOTROPY_EXT))
      : 0;

    let world;
    let actor;
    let particle;
    let sky;
    let skybox;
    try {
      world = program(gl, WORLD_VS, WORLD_FS);
      actor = program(gl, ACTOR_VS, ACTOR_FS);
      particle = program(gl, PARTICLE_VS, PARTICLE_FS);
      sky = program(gl, SKY_VS, SKY_FS);
      skybox = program(gl, SKYBOX_VS, SKYBOX_FS);
    } catch (error) {
      console.error(error);
      return null;
    }

    const white = makeSolidTexture(gl, [255, 255, 255, 255]);
    const checker = makeCheckerTexture(gl);
    const skyVao = gl.createVertexArray();
    const skyBuffer = gl.createBuffer();
    gl.bindVertexArray(skyVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, skyBuffer);
    gl.bufferData(
      gl.ARRAY_BUFFER,
      new Float32Array([-1, -1, 3, -1, -1, 3]),
      gl.STATIC_DRAW
    );
    const skyPos = gl.getAttribLocation(sky.program, "a_pos");
    gl.enableVertexAttribArray(skyPos);
    gl.vertexAttribPointer(skyPos, 2, gl.FLOAT, false, 0, 0);
    gl.bindVertexArray(null);

    const skyboxVao = gl.createVertexArray();
    const skyboxBuffer = gl.createBuffer();
    gl.bindVertexArray(skyboxVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, skyboxBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, skyboxGeometry(2300), gl.STATIC_DRAW);
    const skyboxStride = 5 * 4;
    const skyboxPos = gl.getAttribLocation(skybox.program, "a_pos");
    const skyboxUv = gl.getAttribLocation(skybox.program, "a_uv");
    gl.enableVertexAttribArray(skyboxPos);
    gl.vertexAttribPointer(skyboxPos, 3, gl.FLOAT, false, skyboxStride, 0);
    gl.enableVertexAttribArray(skyboxUv);
    gl.vertexAttribPointer(skyboxUv, 2, gl.FLOAT, false, skyboxStride, 12);
    gl.bindVertexArray(null);

    function createMesh(data) {
      const vao = gl.createVertexArray();
      const buffer = gl.createBuffer();
      gl.bindVertexArray(vao);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      const stride = 7 * 4;
      const pos = gl.getAttribLocation(actor.program, "a_pos");
      const normal = gl.getAttribLocation(actor.program, "a_normal");
      const shade = gl.getAttribLocation(actor.program, "a_shade");
      gl.enableVertexAttribArray(pos);
      gl.vertexAttribPointer(pos, 3, gl.FLOAT, false, stride, 0);
      gl.enableVertexAttribArray(normal);
      gl.vertexAttribPointer(normal, 3, gl.FLOAT, false, stride, 12);
      gl.enableVertexAttribArray(shade);
      gl.vertexAttribPointer(shade, 1, gl.FLOAT, false, stride, 24);
      gl.bindVertexArray(null);
      return { vao, buffer, count: data.length / 7 };
    }

    const actorMeshes = {
      box: createMesh(boxMesh()),
      limb: createMesh(tubeMesh(10, 1, 0.78)),
      torso: createMesh(torsoMesh(10)),
      head: createMesh(headMesh(7, 12)),
      disk: createMesh(diskMesh(22)),
    };

    const MAX_PARTICLES = 4096;
    const particleData = new Float32Array(MAX_PARTICLES * 8);
    const particleVao = gl.createVertexArray();
    const particleBuffer = gl.createBuffer();
    gl.bindVertexArray(particleVao);
    gl.bindBuffer(gl.ARRAY_BUFFER, particleBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, particleData.byteLength, gl.DYNAMIC_DRAW);
    const particleStride = 8 * 4;
    const particlePos = gl.getAttribLocation(particle.program, "a_pos");
    const particleSize = gl.getAttribLocation(particle.program, "a_size");
    const particleColor = gl.getAttribLocation(particle.program, "a_color");
    gl.enableVertexAttribArray(particlePos);
    gl.vertexAttribPointer(particlePos, 3, gl.FLOAT, false, particleStride, 0);
    gl.enableVertexAttribArray(particleSize);
    gl.vertexAttribPointer(particleSize, 1, gl.FLOAT, false, particleStride, 12);
    gl.enableVertexAttribArray(particleColor);
    gl.vertexAttribPointer(particleColor, 4, gl.FLOAT, false, particleStride, 16);
    gl.bindVertexArray(null);

    const api = {
      canvas,
      gl,
      map: null,
      pak: null,
      generation: 0,
      atlases: [],
      sky: null,
      skyName: null,
      batches: [],
      transparent: [],
      texinfo: [],
      texturesLoaded: 0,
      texturesTotal: 0,
      onTextures: null,
      disposed: false,
    };

    const proj = mat4();
    const view = mat4();
    const mvp = mat4();
    const model = mat4();

    function makeSolidTexture(context, rgba) {
      const tex = context.createTexture();
      context.bindTexture(context.TEXTURE_2D, tex);
      context.texImage2D(
        context.TEXTURE_2D,
        0,
        context.RGBA,
        1,
        1,
        0,
        context.RGBA,
        context.UNSIGNED_BYTE,
        new Uint8Array(rgba)
      );
      context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.NEAREST);
      context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.NEAREST);
      return tex;
    }

    function makeCheckerTexture(context) {
      const size = 8;
      const data = new Uint8Array(size * size * 4);
      for (let y = 0; y < size; y++) {
        for (let x = 0; x < size; x++) {
          const i = (y * size + x) * 4;
          const v = (x + y) & 1 ? 235 : 165;
          data[i] = v;
          data[i + 1] = v;
          data[i + 2] = v;
          data[i + 3] = 255;
        }
      }
      const tex = context.createTexture();
      context.bindTexture(context.TEXTURE_2D, tex);
      context.texImage2D(
        context.TEXTURE_2D,
        0,
        context.RGBA,
        size,
        size,
        0,
        context.RGBA,
        context.UNSIGNED_BYTE,
        data
      );
      context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MIN_FILTER, context.LINEAR);
      context.texParameteri(context.TEXTURE_2D, context.TEXTURE_MAG_FILTER, context.LINEAR);
      context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_S, context.REPEAT);
      context.texParameteri(context.TEXTURE_2D, context.TEXTURE_WRAP_T, context.REPEAT);
      return tex;
    }

    function uploadTexture(parsed) {
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage2D(
        gl.TEXTURE_2D,
        0,
        gl.RGBA,
        parsed.width,
        parsed.height,
        0,
        gl.RGBA,
        gl.UNSIGNED_BYTE,
        parsed.pixels
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      if (parsed.mips > 1) {
        gl.texParameteri(
          gl.TEXTURE_2D,
          gl.TEXTURE_MIN_FILTER,
          gl.LINEAR_MIPMAP_LINEAR
        );
        gl.generateMipmap(gl.TEXTURE_2D);
      } else {
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      }
      if (aniso && maxAniso > 1) {
        gl.texParameterf(
          gl.TEXTURE_2D,
          aniso.TEXTURE_MAX_ANISOTROPY_EXT,
          maxAniso
        );
      }
      return { texture: tex, width: parsed.width, height: parsed.height, alpha: parsed.hasAlpha };
    }

    function disposeSky() {
      if (api.sky) {
        for (const texture of api.sky.textures) {
          if (texture) gl.deleteTexture(texture);
        }
      }
      api.sky = null;
    }

    async function loadSky(skyName) {
      if (!api.pak || !skyName) return;
      let textPath = skyName;
      if (!/\.txt$/i.test(textPath)) {
        textPath = `pics/sky/${skyName.replace(/^.*[\\/]/, "")}.txt`;
      }
      const textBytes = await api.pak.get(textPath);
      if (!textBytes || api.skyName !== skyName) return;
      const text = new TextDecoder("utf-8").decode(textBytes);
      const lines = text
        .split(/\r?\n/)
        .map((line) => line.trim())
        .filter(Boolean);
      const textures = [];
      for (let i = 0; i < 6; i++) {
        const line = (lines[i] || "none").trim();
        if (!line || /^none$/i.test(line)) {
          textures.push(null);
          continue;
        }
        let path = line;
        if (!/^textures\//i.test(path)) path = `textures/sky/${path}`;
        if (!/\.m32$/i.test(path)) path += ".m32";
        const bytes = await api.pak.get(path);
        if (!bytes || api.skyName !== skyName) {
          textures.push(null);
          continue;
        }
        const parsed = globalThis.SofM32
          ? globalThis.SofM32.parse(bytes)
          : null;
        if (!parsed) {
          textures.push(null);
          continue;
        }
        const texture = uploadTexture(parsed);
        gl.bindTexture(gl.TEXTURE_2D, texture.texture);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        textures.push(texture.texture);
      }
      if (textures.every((texture) => !texture)) return;
      api.sky = { name: skyName, textures };
    }

    function disposeWorld() {
      const textures = new Set();
      for (const info of api.texinfo) {
        if (info && info.texture) textures.add(info.texture.texture);
        if (info) info.texture = null;
      }
      for (const texture of textures) gl.deleteTexture(texture);
      for (const batch of api.batches) {
        gl.deleteBuffer(batch.buffer);
        gl.deleteVertexArray(batch.vao);
      }
      for (const batch of api.transparent) {
        gl.deleteBuffer(batch.buffer);
        gl.deleteVertexArray(batch.vao);
      }
      for (const atlas of api.atlases) gl.deleteTexture(atlas.texture);
      api.batches = [];
      api.transparent = [];
      api.atlases = [];
      api.texinfo = [];
      api.texturesLoaded = 0;
      api.texturesTotal = 0;
    }

    // Pack each face's first lightmap style into one or more atlas textures.
    function buildLightmaps(map) {
      const atlases = [];
      let current = null;
      let x = 0;
      let y = 0;
      let rowHeight = 0;

      const startAtlas = () => {
        current = {
          index: atlases.length,
          size: ATLAS_SIZE,
          data: new Uint8Array(ATLAS_SIZE * ATLAS_SIZE * 4),
        };
        atlases.push(current);
        x = 0;
        y = 0;
        rowHeight = 0;
      };

      startAtlas();
      for (const face of map.faces) {
        face.lm = null;
        if (face.style.kind === "sky" || face.style.kind === "nodraw") continue;
        if (face.styles && face.styles[0] === 255) continue;
        if (face.lightofs < 0 || !map.lighting.length) continue;
        const w = Math.max(1, (face.extents[0] >> 4) + 1);
        const h = Math.max(1, (face.extents[1] >> 4) + 1);
        const count = w * h;
        const end = face.lightofs + count * 3;
        if (w > ATLAS_SIZE || h > ATLAS_SIZE || end > map.lighting.length)
          continue;
        if (x + w > ATLAS_SIZE) {
          x = 0;
          y += rowHeight + 1;
          rowHeight = 0;
        }
        if (y + h > ATLAS_SIZE) {
          if (atlases.length >= MAX_ATLASES) continue;
          startAtlas();
        }
        const data = current.data;
        const lighting = map.lighting;
        for (let row = 0; row < h; row++) {
          for (let col = 0; col < w; col++) {
            const si = face.lightofs + (row * w + col) * 3;
            const di = ((y + row) * ATLAS_SIZE + (x + col)) * 4;
            data[di] = lighting[si];
            data[di + 1] = lighting[si + 1];
            data[di + 2] = lighting[si + 2];
            data[di + 3] = 255;
          }
        }
        face.lm = {
          atlas: current.index,
          u0: (x + 0.5) / ATLAS_SIZE,
          v0: (y + 0.5) / ATLAS_SIZE,
          du: 1 / ATLAS_SIZE,
          dv: 1 / ATLAS_SIZE,
          w,
          h,
        };
        x += w + 1;
        rowHeight = Math.max(rowHeight, h);
      }

      for (const atlas of atlases) {
        const texture = gl.createTexture();
        gl.bindTexture(gl.TEXTURE_2D, texture);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          ATLAS_SIZE,
          ATLAS_SIZE,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          atlas.data
        );
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
        atlas.texture = texture;
      }
      return atlases;
    }

    function makeBatch(key, texinfoIndex, atlasIndex, transparent, faceCenter) {
      return {
        key,
        texinfoIndex,
        atlasIndex,
        transparent,
        faceCenter,
        buffer: null,
        vao: null,
        count: 0,
        data: [],
      };
    }

    function rebuildBatches() {
      const map = api.map;
      if (!map) return;
      for (const batch of api.batches) {
        gl.deleteBuffer(batch.buffer);
        gl.deleteVertexArray(batch.vao);
      }
      for (const batch of api.transparent) {
        gl.deleteBuffer(batch.buffer);
        gl.deleteVertexArray(batch.vao);
      }
      api.batches = [];
      api.transparent = [];

      const opaque = new Map();
      for (const face of map.faces) {
        if (face.style.kind === "sky" || face.style.kind === "nodraw")
          continue;
        const info = api.texinfo[face.texinfo];
        if (!info) continue;
        const flags = face.flags;
        const water = Boolean(flags & SURF.WARP);
        const trans33 = Boolean(flags & SURF.TRANS33);
        const trans66 = Boolean(flags & SURF.TRANS66);
        const transparent = water || trans33 || trans66;
        let alpha = 1;
        if (water) alpha = 0.62;
        else if (trans33) alpha = 0.33;
        else if (trans66) alpha = 0.66;
        const atlasIndex = face.lm ? face.lm.atlas : -1;
        const scroll = water
          ? [0.035, 0.03]
          : flags & SURF.FLOWING
            ? [0.045, 0]
            : [0, 0];
        const alphaTest =
          !transparent && info.texture && info.texture.alpha ? 0.5 : 0;
        const key = `${face.texinfo}|${atlasIndex}|${alphaTest}`;
        let batch;
        if (transparent) {
          batch = makeBatch(
            `${key}|${face.index}`,
            face.texinfo,
            atlasIndex,
            true,
            face.center
          );
          api.transparent.push(batch);
        } else {
          batch = opaque.get(key);
          if (!batch) {
            batch = makeBatch(key, face.texinfo, atlasIndex, false, null);
            opaque.set(key, batch);
            api.batches.push(batch);
          }
        }
        batch.alpha = alpha;
        batch.alphaTest = alphaTest;
        batch.scroll = scroll;

        const ti = map.texinfo[face.texinfo];
        const vecs = ti.vecs;
        const texW = info.width || 64;
        const texH = info.height || 64;
        const verts = face.vertices;
        const lm = face.lm;
        const uv = new Array(verts.length);
        const lmuv = new Array(verts.length);
        for (let i = 0; i < verts.length; i++) {
          const v = verts[i];
          uv[i] = [
            (v[0] * vecs[0][0] + v[1] * vecs[0][1] + v[2] * vecs[0][2] + vecs[0][3]) / texW,
            (v[0] * vecs[1][0] + v[1] * vecs[1][1] + v[2] * vecs[1][2] + vecs[1][3]) / texH,
          ];
          if (lm) {
            const s =
              (v[0] * vecs[0][0] + v[1] * vecs[0][1] + v[2] * vecs[0][2] + vecs[0][3]) -
              face.texturemins[0];
            const t =
              (v[0] * vecs[1][0] + v[1] * vecs[1][1] + v[2] * vecs[1][2] + vecs[1][3]) -
              face.texturemins[1];
            const sx = Math.min(lm.w - 1, Math.max(0, s / 16));
            const sy = Math.min(lm.h - 1, Math.max(0, t / 16));
            lmuv[i] = [lm.u0 + sx * lm.du, lm.v0 + sy * lm.dv];
          } else {
            lmuv[i] = [0, 0];
          }
        }
        const data = batch.data;
        for (let i = 2; i < verts.length; i++) {
          for (const k of [0, i - 1, i]) {
            const p = verts[k];
            data.push(p[0], p[1], p[2], uv[k][0], uv[k][1], lmuv[k][0], lmuv[k][1]);
          }
        }
      }

      const upload = (batch) => {
        if (!batch.data.length) return;
        batch.vao = gl.createVertexArray();
        batch.buffer = gl.createBuffer();
        gl.bindVertexArray(batch.vao);
        gl.bindBuffer(gl.ARRAY_BUFFER, batch.buffer);
        const array = new Float32Array(batch.data);
        gl.bufferData(gl.ARRAY_BUFFER, array, gl.STATIC_DRAW);
        const stride = 7 * 4;
        const pos = gl.getAttribLocation(world.program, "a_pos");
        const texcoord = gl.getAttribLocation(world.program, "a_uv");
        const lmcoord = gl.getAttribLocation(world.program, "a_lmuv");
        gl.enableVertexAttribArray(pos);
        gl.vertexAttribPointer(pos, 3, gl.FLOAT, false, stride, 0);
        gl.enableVertexAttribArray(texcoord);
        gl.vertexAttribPointer(texcoord, 2, gl.FLOAT, false, stride, 12);
        gl.enableVertexAttribArray(lmcoord);
        gl.vertexAttribPointer(lmcoord, 2, gl.FLOAT, false, stride, 20);
        gl.bindVertexArray(null);
        batch.count = array.length / 7;
        batch.data = null;
      };

      for (const batch of api.batches) upload(batch);
      for (const batch of api.transparent) upload(batch);
    }

    function resolveTexinfo() {
      const map = api.map;
      const seen = new Map();
      api.texinfo = [];
      for (let i = 0; i < map.texinfo.length; i++) {
        const ti = map.texinfo[i];
        let entry = seen.get(ti.texture);
        if (!entry) {
          entry = {
            name: ti.texture,
            texture: null,
            width: 64,
            height: 64,
            tint: [0.62, 0.62, 0.62],
            missing: true,
          };
          seen.set(ti.texture, entry);
        }
        api.texinfo[i] = entry;
      }
      // Give each untextured material a recognisable colour from the first
      // face that uses it.
      const tinted = new Set();
      for (const face of map.faces) {
        const info = api.texinfo[face.texinfo];
        if (!info || !info.missing || tinted.has(info)) continue;
        tinted.add(info);
        info.tint = styleRgb(face);
      }
    }

    async function loadTexture(info, generation) {
      if (!api.pak) return null;
      const name = String(info.name || "")
        .replace(/\\/g, "/")
        .replace(/^textures\//i, "");
      if (!name) return null;
      const candidates = [`textures/${name}.m32`, `${name}.m32`];
      let bytes = null;
      let used = null;
      for (const path of candidates) {
        bytes = await api.pak.get(path);
        if (bytes) {
          used = path;
          break;
        }
      }
      if (!bytes || generation !== api.generation) return null;
      const parsed = globalThis.SofM32
        ? globalThis.SofM32.parse(bytes)
        : null;
      if (!parsed) throw new RendererError("SofM32 is not loaded");
      // The game references textures case-insensitively; the pak lookup
      // already is, but keep the resolved path for the cache key.
      return { ...uploadTexture(parsed), path: used };
    }

    async function loadTextures(generation) {
      const infos = Array.from(new Set(api.texinfo.filter(Boolean)));
      api.texturesTotal = infos.length;
      api.texturesLoaded = 0;
      let loaded = 0;
      const unique = new Map();
      const jobs = infos.map(async (info) => {
        if (!info.missing) return;
        const key = info.name.toLowerCase();
        let job = unique.get(key);
        if (!job) {
          job = loadTexture(info, generation).catch((error) => {
            console.warn(`texture ${info.name}: ${error.message || error}`);
            return null;
          });
          unique.set(key, job);
        }
        const texture = await job;
        if (generation !== api.generation) return;
        if (texture) {
          info.texture = texture;
          info.width = texture.width;
          info.height = texture.height;
          info.tint = [1, 1, 1];
          info.missing = false;
          loaded++;
        }
      });
      await Promise.all(jobs);
      if (generation !== api.generation) return;
      api.texturesLoaded = loaded;
      rebuildBatches();
      if (api.onTextures) api.onTextures(loaded, infos.length);
    }

    api.setMap = (map) => {
      api.generation++;
      disposeWorld();
      api.map = map || null;
      if (!map) return;
      api.atlases = buildLightmaps(map);
      resolveTexinfo();
      rebuildBatches();
      const generation = api.generation;
      if (api.pak) loadTextures(generation);
    };

    api.setPak = async (pak) => {
      api.pak = pak || null;
      // A new stack is authoritative: drop textures resolved from the old
      // one so overrides and previously missing materials are re-read.
      const stale = new Set();
      for (const info of api.texinfo) {
        if (info && info.texture) stale.add(info.texture.texture);
      }
      for (const texture of stale) gl.deleteTexture(texture);
      if (!api.map) return { loaded: 0, total: 0 };
      api.generation++;
      resolveTexinfo();
      const generation = api.generation;
      // Texture sizes change UVs, so rebuild first with placeholders, then
      // again once the real images are decoded.
      rebuildBatches();
      await loadTextures(generation);
      if (api.skyName) {
        disposeSky();
        await loadSky(api.skyName);
      }
      return { loaded: api.texturesLoaded, total: api.texturesTotal };
    };

    api.setSky = async (name) => {
      const skyName = name != null ? String(name).trim() : "";
      if (
        api.skyName === skyName &&
        (api.sky || !skyName || !api.pak)
      )
        return Boolean(api.sky);
      disposeSky();
      api.skyName = skyName;
      if (!skyName || !api.pak) return false;
      await loadSky(skyName);
      return Boolean(api.sky);
    };

    api.resize = () => {
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const width = Math.max(1, Math.round(canvas.clientWidth * dpr));
      const height = Math.max(1, Math.round(canvas.clientHeight * dpr));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      return { width, height };
    };

    api.render = (camera, scene, timeSeconds) => {
      const actors = scene && !Array.isArray(scene) ? scene : {};
      const map = api.map;
      const { width, height } = api.resize();
      gl.viewport(0, 0, width, height);
      gl.clearColor(0.02, 0.025, 0.035, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      if (!map) return;

      const basis = cameraBasis(
        camera.eye || [0, 0, 0],
        camera.angles || [0, 0, 0],
        camera.fov || 90
      );
      const aspect = width / Math.max(1, height);
      perspective(proj, (basis.fov * Math.PI) / 180, aspect, 3, 8192);
      viewMatrixFromBasis(view, basis);
      multiply(mvp, proj, view);

      gl.disable(gl.CULL_FACE);
      gl.disable(gl.DEPTH_TEST);
      gl.depthMask(false);
      gl.disable(gl.BLEND);
      if (api.sky) {
        gl.useProgram(skybox.program);
        gl.uniformMatrix4fv(skybox.uniforms.u_vp, false, mvp);
        gl.uniform3fv(skybox.uniforms.u_eye, basis.eye);
        gl.uniform1i(skybox.uniforms.u_tex, 0);
        gl.activeTexture(gl.TEXTURE0);
        gl.bindVertexArray(skyboxVao);
        for (let axis = 0; axis < 6; axis++) {
          const texture = api.sky.textures[SKY_TEX_ORDER[axis]];
          if (!texture) continue;
          gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.drawArrays(gl.TRIANGLES, axis * 6, 6);
        }
        gl.bindVertexArray(null);
      } else {
        gl.useProgram(sky.program);
        gl.bindVertexArray(skyVao);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        gl.bindVertexArray(null);
      }
      gl.enable(gl.DEPTH_TEST);
      gl.depthMask(true);
      gl.depthFunc(gl.LEQUAL);

      gl.useProgram(world.program);
      const uw = world.uniforms;
      gl.uniformMatrix4fv(uw.u_mvp, false, mvp);
      gl.uniform1i(uw.u_tex, 0);
      gl.uniform1i(uw.u_lm, 1);
      gl.uniform1f(uw.u_time, timeSeconds || 0);
      gl.uniform1f(uw.u_overbright, 2.0);
      gl.activeTexture(gl.TEXTURE0);

      const drawBatch = (batch) => {
        const info = api.texinfo[batch.texinfoIndex];
        if (!info) return;
        const atlas = batch.atlasIndex >= 0 ? api.atlases[batch.atlasIndex] : null;
        gl.activeTexture(gl.TEXTURE0);
        gl.bindTexture(gl.TEXTURE_2D, info.texture ? info.texture.texture : checker);
        gl.activeTexture(gl.TEXTURE1);
        gl.bindTexture(gl.TEXTURE_2D, atlas ? atlas.texture : white);
        gl.uniform3fv(uw.u_tint, info.tint);
        gl.uniform4f(uw.u_color, 1, 1, 1, batch.alpha);
        gl.uniform2fv(uw.u_scroll, batch.scroll);
        gl.uniform1f(uw.u_alphaTest, batch.alphaTest);
        gl.bindVertexArray(batch.vao);
        gl.drawArrays(gl.TRIANGLES, 0, batch.count);
      };

      for (const batch of api.batches) drawBatch(batch);

      const body = actors.body || [];
      const pieces = actors.pieces || [];
      if (body.length || pieces.length) {
        gl.useProgram(actor.program);
        const ua = actor.uniforms;
        gl.uniformMatrix4fv(ua.u_mvp, false, mvp);
        gl.uniform3fv(ua.u_light, LIGHT_DIR);
        gl.uniform1f(ua.u_alpha, 1);
        const drawActor = (item) => {
          const mesh = actorMeshes[item.mesh] || actorMeshes.box;
          gl.uniform3fv(ua.u_color, item.color || [0.7, 0.7, 0.7]);
          gl.uniformMatrix4fv(ua.u_model, false, item.matrix);
          gl.bindVertexArray(mesh.vao);
          gl.drawArrays(gl.TRIANGLES, 0, mesh.count);
        };
        for (const item of body) drawActor(item);
        for (const item of pieces) drawActor(item);
        gl.bindVertexArray(null);
      }

      if (api.transparent.length) {
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        const eye = basis.eye;
        const sorted = api.transparent
          .map((batch) => {
            const c = batch.faceCenter || [0, 0, 0];
            const dx = c[0] - eye[0];
            const dy = c[1] - eye[1];
            const dz = c[2] - eye[2];
            return { batch, d: dx * dx + dy * dy + dz * dz };
          })
          .sort((a, b) => b.d - a.d);
        for (const item of sorted) drawBatch(item.batch);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }

      const pools = actors.pools || [];
      if (pools.length) {
        gl.useProgram(actor.program);
        const ua = actor.uniforms;
        gl.uniformMatrix4fv(ua.u_mvp, false, mvp);
        gl.uniform3fv(ua.u_light, LIGHT_DIR);
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.enable(gl.POLYGON_OFFSET_FILL);
        gl.polygonOffset(-2, -4);
        gl.bindVertexArray(actorMeshes.disk.vao);
        for (const pool of pools) {
          if (!(pool.radius > 0.01)) continue;
          const angle = ((pool.seed || 0) % 628) / 100;
          diskMatrix(model, pool.x, pool.y, pool.z, pool.radius, angle);
          gl.uniformMatrix4fv(ua.u_model, false, model);
          gl.uniform3f(ua.u_color, 0.42, 0.025, 0.03);
          gl.uniform1f(ua.u_alpha, pool.alpha * 0.95);
          gl.drawArrays(gl.TRIANGLES, 0, actorMeshes.disk.count);
          diskMatrix(
            model,
            pool.x,
            pool.y,
            pool.z + 0.04,
            pool.radius * 0.58,
            angle + 0.7
          );
          gl.uniformMatrix4fv(ua.u_model, false, model);
          gl.uniform3f(ua.u_color, 0.22, 0.012, 0.014);
          gl.uniform1f(ua.u_alpha, pool.alpha * 0.8);
          gl.drawArrays(gl.TRIANGLES, 0, actorMeshes.disk.count);
        }
        gl.bindVertexArray(null);
        gl.disable(gl.POLYGON_OFFSET_FILL);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }

      const particles = actors.particles || [];
      if (particles.length) {
        const count = Math.min(MAX_PARTICLES, particles.length);
        for (let i = 0; i < count; i++) {
          const particle = particles[i];
          const offset = i * 8;
          particleData[offset] = particle.x;
          particleData[offset + 1] = particle.y;
          particleData[offset + 2] = particle.z;
          particleData[offset + 3] = particle.size;
          particleData[offset + 4] = particle.color[0];
          particleData[offset + 5] = particle.color[1];
          particleData[offset + 6] = particle.color[2];
          particleData[offset + 7] = particle.alpha;
        }
        gl.useProgram(particle.program);
        gl.uniformMatrix4fv(particle.uniforms.u_mvp, false, mvp);
        gl.uniform1f(
          particle.uniforms.u_pixelScale,
          height * 0.5 * proj[5]
        );
        gl.enable(gl.BLEND);
        gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA);
        gl.depthMask(false);
        gl.bindVertexArray(particleVao);
        gl.bindBuffer(gl.ARRAY_BUFFER, particleBuffer);
        gl.bufferSubData(
          gl.ARRAY_BUFFER,
          0,
          particleData.subarray(0, count * 8)
        );
        gl.drawArrays(gl.POINTS, 0, count);
        gl.bindVertexArray(null);
        gl.depthMask(true);
        gl.disable(gl.BLEND);
      }

      gl.bindVertexArray(null);
    };

    api.stats = () => ({
      texturesLoaded: api.texturesLoaded,
      texturesTotal: api.texturesTotal,
      batches: api.batches.length,
      transparent: api.transparent.length,
      atlases: api.atlases.length,
      texinfo: api.texinfo.length,
    });

    api.dispose = () => {
      api.generation++;
      disposeWorld();
      disposeSky();
      gl.deleteTexture(white);
      gl.deleteTexture(checker);
      gl.deleteBuffer(skyBuffer);
      gl.deleteVertexArray(skyVao);
      gl.deleteBuffer(skyboxBuffer);
      gl.deleteVertexArray(skyboxVao);
      for (const mesh of Object.values(actorMeshes)) {
        gl.deleteBuffer(mesh.buffer);
        gl.deleteVertexArray(mesh.vao);
      }
      gl.deleteBuffer(particleBuffer);
      gl.deleteVertexArray(particleVao);
      gl.deleteProgram(world.program);
      gl.deleteProgram(actor.program);
      gl.deleteProgram(particle.program);
      gl.deleteProgram(sky.program);
      gl.deleteProgram(skybox.program);
      api.disposed = true;
    };

    return api;
  }

  return { create, RendererError };
});
