// Cómo encuadraba el móvil antes de pasar el encuadre al PC: geometry (phone.js) y
// paintFrame (paint.js), copiadas tal cual. geom_test.go comprueba que viewFrame pinta
// lo mismo. No se toca: es la referencia.
//
// Recibe por la entrada [{ w, h, vw, vh, native, adjust, pts: [[x, y]…] }] y devuelve,
// para cada píxel pedido del lienzo, el punto del vídeo que se ve ahí (null: negro).
import { readFileSync } from "node:fs";

let S = null;
const video = {};
const nativeZoom = () => S.native;

function geometry(w, h, vw = video.videoWidth, vh = video.videoHeight, pcFx = false) {
  if (!vw || !vh) return null;
  let a = S.cfg.adjust;
  if (pcFx) a = { ...a, mirror: false, panX: a.mirror ? -(a.panX || 0) : a.panX, brightness: 1, contrast: 1, saturation: 1 };
  const rot = ((a.rotate || 0) % 360 + 360) % 360;
  const rw = rot % 180 ? vh : vw, rh = rot % 180 ? vw : vh;
  const contain = a.fit === "contain";
  const s = (contain ? Math.min(w / rw, h / rh) : Math.max(w / rw, h / rh)) * (nativeZoom() ? 1 : a.zoom);
  const maxX = Math.max(0, (rw * s - w) / 2), maxY = Math.max(0, (rh * s - h) / 2);
  const tx = w / 2 - (a.panX || 0) * maxX, ty = h / 2 - (a.panY || 0) * maxY;
  // Las esquinas del lienzo llevadas al vídeo dan la parte que se ve.
  const r = rot * Math.PI / 180, cos = Math.round(Math.cos(r)), sin = Math.round(Math.sin(r));
  let x0 = vw, y0 = vh, x1 = 0, y1 = 0;
  for (const [px, py] of [[0, 0], [w, 0], [0, h], [w, h]]) {
    let ux = px - tx;
    const uy = py - ty;
    if (a.mirror) ux = -ux;
    const vx = (ux * cos + uy * sin) / s + vw / 2, vy = (-ux * sin + uy * cos) / s + vh / 2;
    x0 = Math.min(x0, vx); x1 = Math.max(x1, vx); y0 = Math.min(y0, vy); y1 = Math.max(y1, vy);
  }
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0));
  x1 = Math.min(vw, Math.ceil(x1)); y1 = Math.min(vh, Math.ceil(y1));
  const cw = x1 - x0, ch = y1 - y0;
  if (cw < 2 || ch < 2) return null;
  const custom = a.brightness !== 1 || a.contrast !== 1 || a.saturation !== 1;
  return {
    w, h, tx, ty, rot, mirror: !!a.mirror, cx: x0, cy: y0, cw, ch,
    bw: Math.max(1, Math.round(cw * s)), bh: Math.max(1, Math.round(ch * s)),
    ox: ((x0 + x1) / 2 - vw / 2) * s, oy: ((y0 + y1) / 2 - vh / 2) * s,
    filter: S.filterOK && custom ? `brightness(${a.brightness}) contrast(${a.contrast}) saturate(${a.saturation})` : "",
    fill: contain || rw * s < w - 1 || rh * s < h - 1,
  };
}

function paintFrame(cx, src, g, cropped) {
  cx.setTransform(1, 0, 0, 1, 0, 0);
  if (g.fill) {
    cx.fillStyle = "#000";
    cx.fillRect(0, 0, g.w, g.h);
  }
  cx.filter = g.filter || "none";
  cx.translate(g.tx, g.ty);
  if (g.mirror) cx.scale(-1, 1);
  if (g.rot) cx.rotate(g.rot * Math.PI / 180);
  const x = g.ox - g.bw / 2, y = g.oy - g.bh / 2;
  if (cropped) cx.drawImage(src, x, y, g.bw, g.bh);
  else cx.drawImage(src, g.cx, g.cy, g.cw, g.ch, x, y, g.bw, g.bh);
  cx.setTransform(1, 0, 0, 1, 0, 0);
  cx.filter = "none";
}

// Un lienzo que no pinta: apunta la transformación y el recorte con los que se dibuja.
function fakeCanvas() {
  let m = [1, 0, 0, 1, 0, 0]; // x' = a·x + c·y + e, y' = b·x + d·y + f
  const mul = (a, b, c, d, e, f) => {
    const [A, B, C, D, E, F] = m;
    m = [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F];
  };
  return {
    filled: false, img: null,
    setTransform(...v) { m = v; },
    translate(x, y) { mul(1, 0, 0, 1, x, y); },
    scale(x, y) { mul(x, 0, 0, y, 0, 0); },
    rotate(r) { mul(Math.cos(r), Math.sin(r), -Math.sin(r), Math.cos(r), 0, 0); },
    fillRect() { this.filled = true; },
    drawImage(_, ...r) { this.img = { m, r, filter: this.filter }; },
  };
}

const out = JSON.parse(readFileSync(0, "utf8")).map((c) => {
  S = { native: c.native, filterOK: true, cfg: { adjust: c.adjust } };
  const g = geometry(c.w, c.h, c.vw, c.vh);
  if (!g) return null;
  const cx = fakeCanvas();
  paintFrame(cx, null, g, false);
  const [a, b, cc, d, e, f] = cx.img.m, det = a * d - b * cc;
  const [sx, sy, sw, sh, x, y, w, h] = cx.img.r;
  return c.pts.map(([px, py]) => {
    const X = px + 0.5 - e, Y = py + 0.5 - f;
    const u = (d * X - cc * Y) / det - x, v = (-b * X + a * Y) / det - y;
    if (u < -1e-6 || v < -1e-6 || u > w + 1e-6 || v > h + 1e-6) return null;
    return [sx + u / w * sw, sy + v / h * sh];
  });
});
process.stdout.write(JSON.stringify(out));
