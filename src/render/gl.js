// Thin WebGL2 helpers. Everything created here is tracked so the renderer can
// rebuild itself after a lost context.

export function openGL(canvas) {
  const attrs = { alpha: false, antialias: false, depth: true, stencil: false, powerPreference: 'high-performance', preserveDrawingBuffer: false, failIfMajorPerformanceCaveat: false };
  const gl = canvas.getContext('webgl2', attrs);
  if (!gl) return null;
  const float = gl.getExtension('EXT_color_buffer_float'), half = float || gl.getExtension('EXT_color_buffer_half_float');
  gl.getExtension('OES_texture_float_linear');
  // Pick the leanest HDR format this GPU can actually render to.
  const tries = [];
  if (float) tries.push([gl.R11F_G11F_B10F, gl.RGB, gl.HALF_FLOAT]);
  if (half) tries.push([gl.RGBA16F, gl.RGBA, gl.HALF_FLOAT]);
  tries.push([gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE]);
  const hdr = tries.find(f => testFormat(gl, f));
  return { gl, software: drawnByProcessor(gl), hdr: { fmt: hdr, isFloat: hdr[0] !== gl.RGBA8 }, ldr: [gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE] };
}

/** True when the browser has no graphics chip to use, usually because hardware
    acceleration is switched off, and is drawing on the processor instead. */
function drawnByProcessor(gl) {
  const x = gl.getExtension('WEBGL_debug_renderer_info'), name = String(gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : gl.RENDERER) || '');
  return /swiftshader|basic render|llvmpipe|softpipe|software|\bwarp\b/i.test(name);
}

function testFormat(gl, [i, f, t]) {
  const tex = gl.createTexture(), fb = gl.createFramebuffer();
  gl.bindTexture(gl.TEXTURE_2D, tex); gl.texImage2D(gl.TEXTURE_2D, 0, i, 4, 4, 0, f, t, null);
  gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
  const ok = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE;
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.deleteFramebuffer(fb); gl.deleteTexture(tex); gl.getError();
  return ok;
}

/** Compilation starts at once but is only waited for on first use, so the
    driver can work on every shader in parallel while the cover is showing. */
export class Program {
  constructor(gl, vs, fs, name) {
    this.gl = gl; this.name = name; this.ready = false; this.u = {}; this.units = {};
    const p = (this.p = gl.createProgram());
    this.sh = [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]].map(([type, src]) => {
      const s = gl.createShader(type);
      gl.shaderSource(s, src); gl.compileShader(s); gl.attachShader(p, s);
      return s;
    });
    gl.linkProgram(p);
  }
  /** Without the extension there is no way to ask, so assume it is done. */
  compiled(ext) { return this.ready || !ext || this.gl.isContextLost() || this.gl.getProgramParameter(this.p, ext.COMPLETION_STATUS_KHR) === true; }
  finish() {
    const { gl, p } = this; this.ready = true;
    if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) {
      const log = this.sh.map(s => gl.getShaderInfoLog(s)).join('\n') + gl.getProgramInfoLog(p);
      throw new Error(`Shader "${this.name}" failed: ${log}`);
    }
    this.sh.forEach(s => gl.deleteShader(s)); this.sh = null;
    const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) || 0;
    let unit = 0;
    gl.useProgram(p);
    for (let i = 0; i < n; i++) {
      const info = gl.getActiveUniform(p, i), key = info.name.replace('[0]', ''), loc = gl.getUniformLocation(p, info.name);
      this.u[key] = { loc, type: info.type };
      if (info.type === gl.SAMPLER_2D) { gl.uniform1i(loc, unit); this.units[key] = unit++; }
    }
  }
  use(vals) { if (!this.ready) this.finish(); this.gl.useProgram(this.p); if (vals) this.set(vals); return this; }
  set(vals) {
    const gl = this.gl;
    for (const k in vals) {
      const u = this.u[k], v = vals[k];
      if (!u || v == null) continue;
      if (u.type === gl.SAMPLER_2D) { gl.activeTexture(gl.TEXTURE0 + this.units[k]); gl.bindTexture(gl.TEXTURE_2D, v.tex || v); }
      else if (u.type === gl.FLOAT) gl.uniform1f(u.loc, v);
      else if (u.type === gl.FLOAT_VEC2) gl.uniform2fv(u.loc, v);
      else if (u.type === gl.FLOAT_VEC3) gl.uniform3fv(u.loc, v);
      else if (u.type === gl.FLOAT_VEC4) gl.uniform4fv(u.loc, v);
      else gl.uniform1i(u.loc, v);
    }
    return this;
  }
}

export function makeTexture(gl, w, h, [internal, format, type], { data = null, wrap = gl.CLAMP_TO_EDGE, mip = false, filter = gl.LINEAR } = {}) {
  const tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D, tex);
  gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, format, type, data);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, wrap); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, wrap);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mip ? gl.LINEAR_MIPMAP_LINEAR : filter);
  if (mip && data) gl.generateMipmap(gl.TEXTURE_2D);
  return { tex, w, h };
}

export function makeTarget(gl, w, h, fmt, opts) {
  w = Math.max(1, Math.round(w)); h = Math.max(1, Math.round(h));
  const t = makeTexture(gl, w, h, fmt, opts);
  t.fb = gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER, t.fb);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t.tex, 0);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  return t;
}
export function freeTarget(gl, t) { if (!t) return; if (t.fb) gl.deleteFramebuffer(t.fb); gl.deleteTexture(t.tex); }
export function bindTarget(gl, t, W, H) { gl.bindFramebuffer(gl.FRAMEBUFFER, t ? t.fb : null); gl.viewport(0, 0, t ? t.w : W, t ? t.h : H); }
