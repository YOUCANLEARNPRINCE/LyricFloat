'use strict';

/**
 * Draws liquid glass: whatever is behind the window, bent and split into colour at the rim.
 * Nothing is drawn between changes, so still glass over a still screen costs nothing.
 */
(function () {
  const MAX_SHAPES = 3;
  // Extra backdrop kept around the canvas so the rim can bend in pixels from outside it
  const MARGIN = 48;
  // The shadow is gone by 11 px out
  const EDGE = 13;

  const VERTEX = `#version 300 es
in vec2 a;
void main() { gl_Position = vec4(a, 0., 1.); }`;

  // Pass 1 cuts out the part of the screen behind the canvas, so blur levels stay small and cheap
  const CROP = `#version 300 es
precision highp float;
uniform sampler2D uSource;
uniform vec4 uCrop;
uniform vec2 uSize;
out vec4 o;
void main() {
  vec2 uv = uCrop.xy + gl_FragCoord.xy / uSize * uCrop.zw;
  uv = 1.0 - abs(1.0 - abs(uv));
  uv = clamp(uv, 0.0, 1.0);
  o = vec4(texture(uSource, uv).rgb, 1.);
}`;

  const GLASS = `#version 300 es
precision highp float;
uniform sampler2D uBack;
uniform vec2 uCanvas;
uniform vec2 uBackSize;
uniform float uScale;
uniform vec4 uBox[${MAX_SHAPES}];
uniform float uRadius[${MAX_SHAPES}];
uniform int uCount;
uniform float uMelt;
uniform float uBend;
uniform float uFrost;
uniform float uTint;
uniform float uShade;
uniform float uRim;
uniform float uFade;
out vec4 o;

float box(vec2 p, vec4 b, float r) {
  vec2 q = abs(p - b.xy) - b.zw + r;
  vec2 c = max(q, 0.);
  // Slightly squarer than a circle, like Apple's continuous corners. Only the disc, alone and as wide as high, is truly round
  float e = uCount == 1 ? mix(2.3, 2., smoothstep(.7, 1., r / max(b.z, b.w))) : 2.3;
  float corner = pow(pow(c.x, e) + pow(c.y, e), 1. / e);
  return min(max(q.x, q.y), 0.) + corner - r;
}
float shape(vec2 p) {
  float d = box(p, uBox[0], uRadius[0]);
  for (int i = 1; i < uCount; i++) {
    float e = box(p, uBox[i], uRadius[i]);
    float h = clamp(.5 + .5 * (e - d) / uMelt, 0., 1.);
    d = mix(e, d, h) - uMelt * h * (1. - h);
  }
  return d;
}
vec3 back(vec2 p, float lod) {
  return textureLod(uBack, (p + ${MARGIN}.) / uBackSize, lod).rgb;
}
vec3 frosted(vec2 p) {
  if (uFrost < .5) return back(p, 0.);
  float lod = log2(max(uFrost * .7, 1.));
  vec3 c = back(p, lod) * 2.;
  for (int i = 0; i < 8; i++) {
    float a = float(i) * 2.4;
    c += back(p + vec2(cos(a), sin(a)) * uFrost * (.45 + .08 * float(i)), lod);
  }
  return c / 10.;
}
// t is 1 at the rim and 0 in the middle
vec3 tinted(vec3 c, vec2 p, float t) {
  float grey = dot(c, vec3(.3, .59, .11));
  // Strong colours go below zero here, and pow() of that gives garbage
  c = max(mix(vec3(grey), c, 1.35), 0.);
  // Bright backdrops get darker glass so white text always reads
  float bright = dot(back(p, 6.), vec3(.3, .59, .11));
  float dim = uTint * mix(.35, 1., smoothstep(.2, .85, bright)) * mix(1., .45, t);
  c = mix(c, pow(c, vec3(1.25)) * vec3(.22, .24, .3), dim);
  return mix(c, vec3(.07, .082, .125), uShade * mix(1., .6, t));
}
void main() {
  vec2 p = vec2(gl_FragCoord.x, uCanvas.y - gl_FragCoord.y) / uScale;
  float d = shape(p);
  float px = 1. / uScale;
  float cover = smoothstep(px * .5, -px * .5, d);
  float s = shape(p - vec2(0., 5.));
  // Gone by 11 px out, just before the window's own edge (HALO in window-geometry.js)
  float shadow = .3 * exp(-max(s, 0.) * .16) * smoothstep(11., 1., d) * (1. - cover);
  if (cover <= 0.) { o = vec4(0., 0., 0., shadow * uFade); return; }

  // Small pieces get a proportionally thinner rim
  float rimW = min(uBend, .55 * min(uBox[0].z, uBox[0].w) + 6.);
  float depth = max(-d, 0.);
  // Nothing bends or shines in the flat middle, so most of the open player skips the costly part
  if (depth > max(rimW, 24.)) { o = vec4(min(tinted(frosted(p), p, 0.), 1.), 1.) * uFade; return; }

  vec2 n = normalize(vec2(shape(p + vec2(.7, 0.)) - shape(p - vec2(.7, 0.)),
                          shape(p + vec2(0., .7)) - shape(p - vec2(0., .7))) + 1e-5);
  float t = clamp(1. - depth / rimW, 0., 1.);
  // Curved rim: light bends hard at the edge and not at all in the flat middle
  float bend = (1. - sqrt(max(1. - t * t, 0.))) * rimW * 2.1;
  vec2 q = p - n * bend;
  vec3 c = frosted(q);
  float split = t * t * .22;
  if (split > .004) {
    c.r = mix(c.r, frosted(p - n * bend * (1. - split)).r, .9);
    c.b = mix(c.b, frosted(p - n * bend * (1. + split)).b, .9);
  }

  c = tinted(c, p, t);

  float facing = dot(n, normalize(vec2(-.45, -.9)));
  float lit = .16 + .84 * pow(abs(facing), 2.) * (facing > 0. ? 1. : .7);
  float line = smoothstep(1.6, .35, depth);
  float glow = exp(-depth * .24) * .12;
  // Pull back the additive rim on already-bright edges so the top never blows out flat white
  float rimHeadroom = 1.0 - smoothstep(.35, .95, dot(c, vec3(.3, .59, .11))) * .72;
  c += (line * .46 + glow) * lit * uRim * rimHeadroom;
  // Thin dark core just inside the light line gives the rim its thickness
  c *= 1. - .22 * smoothstep(1.5, 3., depth) * smoothstep(8., 3., depth) * (1. - lit);

  float a = cover + shadow * (1. - cover);
  o = vec4(min(c, 1.) * cover, a) * uFade;
}`;

  function compile(gl, fragment) {
    const program = gl.createProgram();
    for (const [type, text] of [[gl.VERTEX_SHADER, VERTEX], [gl.FRAGMENT_SHADER, fragment]]) {
      const shader = gl.createShader(type);
      gl.shaderSource(shader, text);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
    }
    gl.bindAttribLocation(program, 0, 'a');
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      throw new Error(gl.getShaderInfoLog(gl.getAttachedShaders(program)[1]) || gl.getProgramInfoLog(program));
    }
    const at = {};
    const total = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < total; i++) {
      const name = gl.getActiveUniform(program, i).name.replace('[0]', '');
      at[name] = gl.getUniformLocation(program, name);
    }
    return { program, at };
  }

  function texture(gl, minFilter) {
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, minFilter);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    return tex;
  }

  /**
   * Returns null where WebGL2 is missing; the caller keeps its plain CSS surface.
   * onLost and onRestored tell it when the graphics driver resets, as after sleep.
   */
  function createLens(canvas, { onLost, onRestored }) {
    const gl = canvas.getContext('webgl2', { alpha: true, antialias: false });
    if (!gl) return null;

    let crop;
    let glass;
    let sourceTex;
    let backTex;
    let target;

    const look = { melt: 17, bend: 38, frost: 9, tint: 0.8, shade: 0, rim: 1, fade: 1 };
    let shapes = [];
    let backW = 0;
    let backH = 0;
    let queued = 0;

    function build() {
      crop = compile(gl, CROP);
      glass = compile(gl, GLASS);
      gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
      gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
      sourceTex = texture(gl, gl.LINEAR);
      backTex = texture(gl, gl.LINEAR_MIPMAP_LINEAR);
      target = gl.createFramebuffer();
      backW = 0;
      backH = 0;
    }
    build();

    canvas.addEventListener('webglcontextlost', (e) => {
      e.preventDefault();
      onLost();
    });
    canvas.addEventListener('webglcontextrestored', () => {
      build();
      onRestored();
    });

    /**
     * source: image, canvas or video. view: which part of it lies behind the canvas,
     * in fractions of the source: { x, y, w, h }.
     */
    function setBackdrop(source, view) {
      if (gl.isContextLost()) return;
      // The pictures have one pixel per CSS pixel, so a finer copy would add work and no detail
      const w = canvas.clientWidth + MARGIN * 2;
      const h = canvas.clientHeight + MARGIN * 2;
      const mx = (MARGIN / canvas.clientWidth) * view.w;
      const my = (MARGIN / canvas.clientHeight) * view.h;
      gl.bindTexture(gl.TEXTURE_2D, sourceTex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, source);
      gl.bindTexture(gl.TEXTURE_2D, backTex);
      if (w !== backW || h !== backH) {
        backW = w;
        backH = h;
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      }
      gl.bindFramebuffer(gl.FRAMEBUFFER, target);
      gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, backTex, 0);
      gl.viewport(0, 0, w, h);
      gl.useProgram(crop.program);
      gl.bindTexture(gl.TEXTURE_2D, sourceTex);
      gl.uniform4f(crop.at.uCrop, view.x - mx, view.y - my, view.w + mx * 2, view.h + my * 2);
      gl.uniform2f(crop.at.uSize, w, h);
      gl.disable(gl.BLEND);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      gl.bindTexture(gl.TEXTURE_2D, backTex);
      gl.generateMipmap(gl.TEXTURE_2D);
      requestDraw();
    }

    /** Shapes are { x, y, w, h, r } in CSS pixels. Neighbours melt together like drops. */
    function setShapes(next) {
      shapes = next.slice(0, MAX_SHAPES);
      requestDraw();
    }

    function setLook(next) {
      Object.assign(look, next);
      requestDraw();
    }

    function requestDraw() {
      if (queued) return;
      queued = requestAnimationFrame(draw);
    }

    function draw() {
      cancelAnimationFrame(queued);
      queued = 0;
      if (!shapes.length || !backW || gl.isContextLost()) return;
      const boxes = new Float32Array(MAX_SHAPES * 4);
      const radii = new Float32Array(MAX_SHAPES);
      shapes.forEach((s, i) => {
        boxes.set([s.x + s.w / 2, s.y + s.h / 2, s.w / 2, s.h / 2], i * 4);
        radii[i] = Math.min(s.r, s.w / 2, s.h / 2);
      });
      const scale = canvas.width / canvas.clientWidth || 1;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      // Only the glass and its shadow are worked out, not the empty window around them
      const left = Math.floor((Math.min(...shapes.map((s) => s.x)) - EDGE) * scale);
      const right = Math.ceil((Math.max(...shapes.map((s) => s.x + s.w)) + EDGE) * scale);
      const top = Math.floor((Math.min(...shapes.map((s) => s.y)) - EDGE) * scale);
      const bottom = Math.ceil((Math.max(...shapes.map((s) => s.y + s.h)) + EDGE) * scale);
      gl.enable(gl.SCISSOR_TEST);
      gl.scissor(left, canvas.height - bottom, Math.max(0, right - left), Math.max(0, bottom - top));
      gl.useProgram(glass.program);
      gl.bindTexture(gl.TEXTURE_2D, backTex);
      gl.uniform2f(glass.at.uCanvas, canvas.width, canvas.height);
      gl.uniform2f(glass.at.uBackSize, backW, backH);
      gl.uniform1f(glass.at.uScale, scale);
      gl.uniform4fv(glass.at.uBox, boxes);
      gl.uniform1fv(glass.at.uRadius, radii);
      gl.uniform1i(glass.at.uCount, shapes.length);
      gl.uniform1f(glass.at.uMelt, look.melt);
      gl.uniform1f(glass.at.uBend, look.bend);
      gl.uniform1f(glass.at.uFrost, look.frost);
      gl.uniform1f(glass.at.uTint, look.tint);
      gl.uniform1f(glass.at.uShade, look.shade);
      gl.uniform1f(glass.at.uRim, look.rim);
      gl.uniform1f(glass.at.uFade, look.fade);
      gl.drawArrays(gl.TRIANGLES, 0, 3);
      gl.disable(gl.SCISSOR_TEST);
    }

    function resize() {
      const scale = window.devicePixelRatio || 1;
      canvas.width = Math.round(canvas.clientWidth * scale);
      canvas.height = Math.round(canvas.clientHeight * scale);
      requestDraw();
    }
    resize();

    return { setBackdrop, setShapes, setLook, resize, draw };
  }

  window.GlassLens = { createLens };
})();
