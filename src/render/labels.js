// Text drawn on the page itself. Strings are packed into one texture.
export const FACE = '"Novasling Capitals"';
const W = 2048, H = 512, SIZE = 52, ROW = 64;

export class Labels {
  constructor(gl) {
    this.gl = gl; this.map = new Map();
    this.c = document.createElement('canvas'); this.c.width = W; this.c.height = H;
    this.x = this.c.getContext('2d'); this.tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    this.set([]);
  }
  set(strings) {
    const { x, gl } = this;
    this.map.clear();
    x.globalCompositeOperation = 'source-over'; x.fillStyle = '#000'; x.fillRect(0, 0, W, H); x.fillStyle = '#fff'; x.textBaseline = 'alphabetic';
    let px = 4, py = 0;
    for (const s of new Set(strings)) {
      if (!s) continue;
      const greek = /[\u0370-\u03ff]/.test(s);
      x.font = greek ? `italic ${SIZE}px Georgia, "Times New Roman", serif` : `${SIZE}px ${FACE}, Georgia, serif`;
      if ('letterSpacing' in x) x.letterSpacing = greek ? '0px' : '5px';
      const w = Math.min(W - 8, Math.ceil(x.measureText(s).width) + 6);
      if (px + w > W) { px = 4; py += ROW; }
      if (py + ROW > H) break;
      x.fillText(s, px + 2, py + 48);
      this.map.set(s, { u0: px / W, v0: py / H, u1: (px + w) / W, v1: (py + ROW) / H, w, h: ROW });
      px += w + 8;
    }
    gl.bindTexture(gl.TEXTURE_2D, this.tex);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false); gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, this.c); gl.generateMipmap(gl.TEXTURE_2D);
  }
  get(s) { return this.map.get(s); }
}
