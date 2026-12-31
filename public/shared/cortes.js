// Motor do provador: entende a cabeça na foto e desenha o corte fio a fio.
//
// 1. Os pontos do rosto dão a posição da cabeça em 3D (giro, inclinação e tamanho).
// 2. O recorte de cabelo, pele e roupa diz onde está a raiz de verdade e a cor do cabelo.
// 3. O cabelo antigo sai: vira fundo fora do crânio e couro cabeludo dentro dele.
// 4. O corte novo nasce no crânio 3D: degradê na lateral, fios longos em cima, orelha por cima de tudo.
//
// Medidas em "meia largura do rosto": 1 = da linha do nariz até a têmpora. y = 0 na altura da têmpora.

const C = { y: .35, z: -.145 }, R = [1.115, 1.38, 1.24]; // crânio médio, conferido com os pontos do rosto
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const mix = (a, b, t) => a + (b - a) * t;
const mix3 = (a, b, t) => [mix(a[0], b[0], t), mix(a[1], b[1], t), mix(a[2], b[2], t)];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const norm = a => { const l = Math.hypot(a[0], a[1], a[2]) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const lum = c => c[0] * .3 + c[1] * .59 + c[2] * .11;
const DEG = 180 / Math.PI;
function rng(seed) { let s = seed >>> 0; return () => { s = (s + 0x6D2B79F5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; }; }
const canvasOf = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };

export const SIZE = 150; // tamanho de trabalho: meia largura do rosto em pixels

// ---------------- entender a cabeça ----------------
// Contorno do rosto por ângulo (0 = testa, 90 = orelha): onde a pele termina e a raiz pode começar.
const EDGE = [[0, 1], [14, .99], [27, .94], [42, .83], [54, .67], [64, .47], [74, .25], [80, .02], [84, -.18], [89, -.2], [93, .2], [108, .12], [116, -.45], [180, -.72]];
const edgeAt = a => { a = Math.abs(a); for (let i = 1; i < EDGE.length; i++) if (a <= EDGE[i][0]) return mix(EDGE[i - 1][1], EDGE[i][1], (a - EDGE[i - 1][0]) / (EDGE[i][0] - EDGE[i - 1][0])); return EDGE.at(-1)[1]; };

export function readHead(photo, lm, masks) {
  const W = photo.width, H = photo.height;
  const P = i => [lm[i].x * W, -lm[i].y * H, -lm[i].z * W], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const L = P(127), Rr = P(356), O = [(L[0] + Rr[0]) / 2, (L[1] + Rr[1]) / 2, (L[2] + Rr[2]) / 2];
  let X = sub(Rr, L); const hw = Math.hypot(...X) / 2; X = norm(X);
  let Y = sub(P(10), P(152)); const k = dot(Y, X); Y = norm([Y[0] - X[0] * k, Y[1] - X[1] * k, Y[2] - X[2] * k]);
  const Z = cross(X, Y), top = dot(sub(P(10), O), Y) / hw;
  const sy = clamp(top, .8, 1.25); // testa mais alta ou mais baixa que a média
  const h = { W, H, hw, O, X, Y, Z, sy, cy: C.y * sy, ry: R[1] * sy, photo, yaw: Math.asin(clamp(Z[0], -1, 1)) * DEG };
  h.masks = masks; h.lm = lm;
  h.box = [Math.max(0, Math.floor(O[0] - hw * 2.5)), Math.max(0, Math.floor(-O[1] - hw * 2.9)), Math.min(W, Math.ceil(O[0] + hw * 2.5)), Math.min(H, Math.ceil(-O[1] + hw * 2.6))];
  h.src = photo.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H);
  h.oval = ovalMask(h); h.cast = (x, y) => castJoin(h, x, y);
  readHairline(h); readColors(h); h.plate = clearHair(h);
  return h;
}
const project = (h, p) => [h.O[0] + h.hw * (p[0] * h.X[0] + p[1] * h.Y[0] + p[2] * h.Z[0]), -h.O[1] - h.hw * (p[0] * h.X[1] + p[1] * h.Y[1] + p[2] * h.Z[1]), p[0] * h.X[2] + p[1] * h.Y[2] + p[2] * h.Z[2]];
const toCam = (h, v) => [v[0] * h.X[0] + v[1] * h.Y[0] + v[2] * h.Z[0], v[0] * h.X[1] + v[1] * h.Y[1] + v[2] * h.Z[1], v[0] * h.X[2] + v[1] * h.Y[2] + v[2] * h.Z[2]];
const normalAt = (h, p) => norm([p[0] / (R[0] * R[0]), (p[1] - h.cy) / (h.ry * h.ry), (p[2] - C.z) / (R[2] * R[2])]);
const azimuth = p => Math.atan2(p[0], p[2] - C.z) * DEG;
// Ponto do crânio atrás de um pixel (null fora dele). O quarto valor é a distância até a borda.
function cast(h, px, py) {
  const a = (px - h.O[0]) / h.hw, b = (-py - h.O[1]) / h.hw, { X, Y, Z } = h;
  const o = [a * X[0] + b * X[1], a * Y[0] + b * Y[1] - h.cy, a * Z[0] + b * Z[1] - C.z], d = [X[2], Y[2], Z[2]], r = [R[0], h.ry, R[2]];
  let A = 0, B = 0, D = -1;
  for (let i = 0; i < 3; i++) { const q = 1 / (r[i] * r[i]); A += d[i] * d[i] * q; B += o[i] * d[i] * q; D += o[i] * o[i] * q; }
  const disc = B * B - A * D; if (disc <= 0) return null;
  const t = (-B + Math.sqrt(disc)) / A;
  return [o[0] + d[0] * t, o[1] + d[1] * t + h.cy, o[2] + d[2] * t + C.z, disc];
}
function castJoin(h, px, py) {
  const p = cast(h, px, py); if (!h.join || (p && p[3] > .2)) return p;
  const x = (px | 0) - h.box[0], y = (py | 0) - h.box[1]; if (x < 0 || y < 0 || x >= h.joinW || y >= h.joinH || h.join[(y * h.joinW + x) * 4 + 3] < 128) return p;
  if (p) { p[3] = .2; return p; }
  const st = px < h.O[0] ? 1 : -1; for (let k = 1; k < h.hw * .4; k++) if (cast(h, px + st * k, py)) { const q = cast(h, px + st * (k + 3), py) || cast(h, px + st * k, py); q[3] = .2; return q; }
  return null;
}
const at = (m, h, x, y) => { x |= 0; y |= 0; return x < 0 || y < 0 || x >= h.W || y >= h.H ? 0 : m[y * h.W + x]; };

// Contorno do rosto preenchido: serve para separar a orelha (pele fora dele) da face.
const OVAL = [10, 338, 297, 332, 284, 251, 389, 356, 454, 323, 361, 288, 397, 365, 379, 378, 400, 377, 152, 148, 176, 149, 150, 136, 172, 58, 132, 93, 234, 127, 162, 21, 54, 103, 67, 109];
function ovalMask(h) {
  const c = canvasOf(h.W, h.H), x = c.getContext('2d', { willReadFrequently: true });
  x.fillStyle = '#fff'; x.beginPath(); OVAL.forEach((i, k) => x[k ? 'lineTo' : 'moveTo'](h.lm[i].x * h.W, h.lm[i].y * h.H)); x.closePath(); x.fill();
  const d = x.getImageData(0, 0, h.W, h.H).data, m = new Uint8Array(h.W * h.H);
  for (let i = 0; i < m.length; i++) m[i] = d[i * 4 + 3];
  return m;
}
// Onde nasce o cabelo desta pessoa: sobe do rosto até a pele acabar. Entradas e testa alta aparecem aqui.
function readHairline(h) {
  const { hair, face } = h.masks, n = 61, raw = [];
  for (let i = 0; i < n; i++) {
    const a = -75 + i * 2.5, y0 = edgeAt(a) * h.sy;
    // Na têmpora o cabelo avança para dentro do rosto; na testa, só para cima.
    const lo = -.04 - .2 * smooth(34, 48, Math.abs(a)); let up = null;
    for (let s = lo; s <= .55; s += .015) {
      const p = onSkull(h, a, y0 + s), n3 = toCam(h, normalAt(h, p)); if (n3[2] < .12) break;
      const q = project(h, p), hr = at(hair, h, q[0], q[1]);
      if (hr > .5) { up = s; break; }
      if (s > .1 && at(face, h, q[0], q[1]) < .3) break;
    }
    // Cabelo já no começo da busca é franja caindo no rosto: não diz onde é a raiz.
    raw.push(up == null || up <= lo + .07 ? null : up);
  }
  const got = raw.filter(v => v != null).sort((a, b) => a - b), med = got.length ? got[got.length >> 1] : .13;
  const fill = raw.map((v, i) => v ?? raw[n - 1 - i] ?? mix(Math.min(med, .2), .02, smooth(30, 72, Math.abs(-75 + i * 2.5))));
  h.line = fill.map((_, i) => { const w = fill.slice(Math.max(0, i - 3), i + 4).sort((a, b) => a - b); return w[w.length >> 1]; }).map((_, i, a) => { const w = a.slice(Math.max(0, i - 2), i + 3); return w.reduce((x, y) => x + y, 0) / w.length; });
}
const lineAt = (h, a) => { const e = edgeAt(a) * h.sy; if (Math.abs(a) >= 80) return e; const t = clamp((a + 75) / 2.5, 0, 59.999), i = t | 0; return e + mix(h.line[i], h.line[i + 1], t - i) * (1 - smooth(74, 80, Math.abs(a))); };
// Ponto do crânio com um ângulo e uma altura.
function onSkull(h, a, y) {
  const s = Math.sqrt(Math.max(0, 1 - ((y - h.cy) / h.ry) ** 2)), t = a / DEG, k = s / Math.sqrt((Math.sin(t) / R[0]) ** 2 + (Math.cos(t) / R[2]) ** 2);
  return [Math.sin(t) * k, y, Math.cos(t) * k + C.z];
}

function readColors(h) {
  const { hair, face } = h.masks, d = h.src.data, hs = [], ss = [], side = [[0, 0], [0, 0]], [x0, y0, x1, y1] = h.box, step = Math.max(1, Math.round(h.hw / 60));
  for (let y = y0; y < y1; y += step) for (let x = x0; x < x1; x += step) {
    const i = y * h.W + x, c = [d[i * 4], d[i * 4 + 1], d[i * 4 + 2]];
    if (hair[i] > .92) hs.push(c);
    if (face[i] > .95 && h.oval[i]) { const v = (-y - h.O[1]) / h.hw; if (v > .35) ss.push(c); if (v < .1 && v > -.9) { const s = side[x < h.O[0] ? 0 : 1]; s[0] += lum(c); s[1]++; } }
  }
  const pick = (l, a, b) => { const p = l.slice(Math.floor(l.length * a), Math.max(Math.floor(l.length * a) + 1, Math.floor(l.length * b))); return p.reduce((s, c) => [s[0] + c[0], s[1] + c[1], s[2] + c[2]], [0, 0, 0]).map(v => v / p.length); };
  const byLum = l => l.sort((a, b) => lum(a) - lum(b));
  h.hairArea = hs.length * step * step / (h.hw * h.hw); byLum(hs); byLum(ss);
  h.skin = ss.length ? pick(ss, .35, .65) : [190, 145, 120];
  // Careca ou raspado: a cor vem da sobrancelha.
  if (hs.length < 60) {
    const br = [];
    for (const i of [70, 63, 105, 66, 107, 300, 293, 334, 296, 336]) for (let k = -2; k < 5; k++) { const q = ((h.lm[i].y * h.H + k) | 0) * h.W + (h.lm[i].x * h.W | 0); br.push([d[q * 4], d[q * 4 + 1], d[q * 4 + 2]]); }
    byLum(br); const c = pick(br, 0, .3); hs.push(...Array.from({ length: 60 }, (_, i) => c.map(v => v * (.5 + i / 60))));
  }
  const dark = pick(hs, .04, .2), mid = pick(hs, .4, .6), light = pick(hs, .86, .97);
  // Cabelo tem de ser mais escuro que o próprio brilho, mesmo com foto estourada.
  h.tone = { dark: mix3(dark, [0, 0, 0], .25), mid, light: lum(light) < lum(mid) * 1.35 + 14 ? light.map((v, i) => Math.min(255, mid[i] * 1.4 + 16)) : light };
  const [l, r] = side.map(s => s[0] / (s[1] || 1)), bias = clamp((r - l) / (r + l + 1) * 3.2, -.75, .75);
  h.light = norm([bias, .85, .62]); h.lit = lum(h.skin) / 170;
}

// Preenche buracos com o que está em volta, do grande para o pequeno.
function fillFrom(w, hgt, rgb, a) {
  const levels = [{ w, h: hgt, c: rgb, a }];
  while (levels.at(-1).w > 2 && levels.at(-1).h > 2) {
    const s = levels.at(-1), nw = s.w + 1 >> 1, nh = s.h + 1 >> 1, c = new Float32Array(nw * nh * 3), al = new Float32Array(nw * nh);
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) { const i = y * s.w + x, j = (y >> 1) * nw + (x >> 1), k = s.a[i]; if (!k) continue; al[j] += k; for (let q = 0; q < 3; q++) c[j * 3 + q] += s.c[i * 3 + q] * k; }
    for (let j = 0; j < al.length; j++) if (al[j]) { for (let q = 0; q < 3; q++) c[j * 3 + q] /= al[j]; al[j] = Math.min(1, al[j]); }
    levels.push({ w: nw, h: nh, c, a: al });
  }
  for (let l = levels.length - 2; l >= 0; l--) {
    const s = levels[l], b = levels[l + 1];
    for (let y = 0; y < s.h; y++) for (let x = 0; x < s.w; x++) {
      const i = y * s.w + x, k = s.a[i]; if (k >= 1) continue;
      const fx = clamp(x / 2 - .25, 0, b.w - 1), fy = clamp(y / 2 - .25, 0, b.h - 1), xa = fx | 0, ya = fy | 0, xb = Math.min(b.w - 1, xa + 1), yb = Math.min(b.h - 1, ya + 1), tx = fx - xa, ty = fy - ya;
      for (let q = 0; q < 3; q++) { const v = mix(mix(b.c[(ya * b.w + xa) * 3 + q], b.c[(ya * b.w + xb) * 3 + q], tx), mix(b.c[(yb * b.w + xa) * 3 + q], b.c[(yb * b.w + xb) * 3 + q], tx), ty); s.c[i * 3 + q] = mix(v, s.c[i * 3 + q], k); }
      s.a[i] = 1;
    }
  }
  return rgb;
}
// Tira o cabelo da foto: fundo fora do crânio, couro cabeludo dentro. Guarda também a orelha.
function clearHair(h) {
  const [x0, y0, x1, y1] = h.box, w = x1 - x0, hh = y1 - y0, n = w * hh, d = h.src.data, { hair, face } = h.masks, r = rng(7);
  const grow = spread(h, hair, x0, y0, w, hh, Math.round(h.hw * .075)), near = spread(h, hair, x0, y0, w, hh, Math.max(1, Math.round(h.hw * .03))), wide = soften(spread(h, hair, x0, y0, w, hh, Math.round(h.hw * .17)), w, hh, Math.round(h.hw * .07));
  const bg = new Float32Array(n * 3), ba = new Float32Array(n), sk = new Float32Array(n * 3), sa = new Float32Array(n), ear = new Float32Array(n);
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, j = (y + y0) * h.W + x + x0, v = (-(y + y0) - h.O[1]) / h.hw;
    for (let q = 0; q < 3; q++) bg[i * 3 + q] = sk[i * 3 + q] = d[j * 4 + q];
    if (grow[i] < .04 && face[j] < .2) ba[i] = 1;
    // Pele limpa, longe da sombra que o cabelo faz na testa.
    const hx = Math.abs((x + x0 - h.O[0]) / h.hw); // sem olho, sobrancelha nem boca
    if (face[j] > .9 && wide[i] < .12 && v > -.75 && (v > .68 || v < -.08 || hx > .88) && !(v < -.5 && hx < .5)) sa[i] = 1;
    ear[i] = h.oval[j] || hx < .92 || v > .42 || v < -.8 ? 0 : smooth(.35, .75, face[j]) * (1 - smooth(.3, .65, hair[j]));
  }
  biggest(ear, w, hh, h.O[0] - x0); h.ear = ear; joinEars(h, ear, w, hh);
  // Pedaço solto de orelha, quase toda tampada: some junto com o cabelo.
  const lost = new Uint8Array(n); for (let i = 0; i < n; i++) if (ear[i] > 0 && h.earSeen[(i % w) + x0 < h.O[0] ? 0 : 1] < .06) { lost[i] = 1; ear[i] = 0; ba[i] = 0; }
  const above = browLine(h);
  // Sem testa limpa à vista (franja inteira): vale a pele do rosto todo.
  if (sa.reduce((a, v) => a + v, 0) < h.hw * h.hw * .04) for (let i = 0; i < n; i++) { const j = (((i / w) | 0) + y0) * h.W + (i % w) + x0; if (face[j] > .95 && h.oval[j] && grow[i] < .1) sa[i] = 1; }
  fillFrom(w, hh, bg, ba); fillFrom(w, hh, sk, sa);
  const out = new ImageData(w, hh), o = out.data;
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, j = (y + y0) * h.W + x + x0, g = (r() - .5) * 6, p = h.cast(x + x0, y + y0);
    // Perto da sobrancelha só sai o que é cabelo mesmo; na testa sai também a sombra da franja.
    const free = p && face[j] > .3 ? smooth(.02, .07, (above(x + x0) - y - y0) / h.hw) : 1;
    let m = lost[i] ? 1 : Math.max(smooth(.25, .6, hair[j]), smooth(.15, .6, near[i]), smooth(.03, .5, grow[i]) * free), c = [d[j * 4], d[j * 4 + 1], d[j * 4 + 2]];
    if (p) m = Math.max(m, smooth(.0, .9, wide[i]) * free * (ear[i] > .3 ? 0 : 1));
    if (m > 0) {
      let f = [bg[i * 3] + g, bg[i * 3 + 1] + g, bg[i * 3 + 2] + g];
      if (p) {
        // A pele do topo repete o tom da testa e escurece ao virar para o lado.
        const nz = toCam(h, normalAt(h, p)), e = p[1] - lineAt(h, azimuth(p)), a = smooth(0, .035, p[3]) * (p[1] > -.42 ? 1 : 0), sh = mix(1, .66 + .34 * Math.pow(clamp(nz[2]), .55), smooth(-.1, .6, e));
        // pele na sombra fica mais quente, não cinza
        f = mix3(f, [sk[i * 3] * Math.pow(sh, .75) + g, sk[i * 3 + 1] * sh + g, sk[i * 3 + 2] * Math.pow(sh, 1.15) + g], a);
      }
      c = mix3(c, f, m);
    }
    o[i * 4] = c[0]; o[i * 4 + 1] = c[1]; o[i * 4 + 2] = c[2]; o[i * 4 + 3] = 255;
  }
  return out;
}
// Altura (em pixels) do topo da sobrancelha em cada coluna; fora dela, o canto do olho.
function browLine(h) {
  const pts = [70, 63, 105, 66, 107, 336, 296, 334, 293, 300].map(i => [h.lm[i].x * h.W, h.lm[i].y * h.H]).sort((a, b) => a[0] - b[0]);
  const eye = (h.lm[33].y + h.lm[263].y) / 2 * h.H, pad = h.hw * .05;
  const first = pts[0], last = pts.at(-1), low = eye + h.hw * .25;
  return x => {
    if (x <= first[0]) return mix(first[1], low, smooth(pad * .4, pad * 3.2, first[0] - x));
    if (x >= last[0]) return mix(last[1], low, smooth(pad * .4, pad * 3.2, x - last[0]));
    for (let i = 1; i < pts.length; i++) if (x <= pts[i][0]) return mix(pts[i - 1][1], pts[i][1], (x - pts[i - 1][0]) / (pts[i][0] - pts[i - 1][0] || 1));
    return last[1];
  };
}
// Quando o cabelo sai de cima da orelha sobra um vão. Esta faixa liga o crânio à orelha.
function joinEars(h, ear, w, hh) {
  const [x0, y0] = h.box, u = h.hw, c = canvasOf(w, hh), g = c.getContext('2d', { willReadFrequently: true }); h.earSeen = [0, 0]; g.fillStyle = '#fff';
  for (const s of [0, 1]) {
    let top = 1e9, bot = -1, tx = 0, bx = 0;
    for (let y = 0; y < hh; y++) { const v = (-(y + y0) - h.O[1]) / u; if (v > .55 || v < -.65) continue; for (let x = 0; x < w; x++) { if ((x + x0 < h.O[0] ? 0 : 1) !== s || ear[y * w + x] < .6) continue; h.earSeen[s] += 1 / (u * u); if (y < top) { top = y; tx = x; } if (y > bot) { bot = y; bx = x; } } }
    if (h.earSeen[s] < .03) continue;
    const mid = h.O[0] - x0, cy = -h.O[1] - y0, up = top - u * .02, a = edgeX(h, s, up + y0) - x0;
    const inner = s ? Math.min : Math.max;
    g.beginPath(); g.moveTo(mid, up); g.lineTo(a, up); g.quadraticCurveTo(mix(a, tx, .35), top, tx, top + u * .05); g.lineTo(inner(tx, bx), mix(top, bot, .5)); g.lineTo(bx, bot); g.lineTo(mid, Math.min(bot, cy + u * .3)); g.closePath(); g.fill();
  }
  h.join = g.getImageData(0, 0, w, hh).data; h.joinW = w; h.joinH = hh;
}
const edgeX = (h, s, y) => { let x = h.O[0]; const st = s ? 1 : -1; for (let k = 0; k < h.hw * 1.6 && cast(h, x, y); k++) x += st; return x; };
// Média das redondezas, duas passadas: tira o degrau da borda de um recorte.
function soften(m, w, hh, r) {
  const run = (s, len, count, step, line) => { const t = new Float32Array(s.length); for (let c = 0; c < count; c++) { let sum = 0; for (let k = -r; k < len; k++) { if (k + r < len) sum += s[c * line + (k + r) * step]; if (k - r - 1 >= 0) sum -= s[c * line + (k - r - 1) * step]; if (k >= 0) t[c * line + k * step] = sum / (Math.min(len - 1, k + r) - Math.max(0, k - r) + 1); } } return t; };
  for (let i = 0; i < 2; i++) m = run(run(m, w, hh, 1, w), hh, w, w, 1);
  return m;
}
// Fica só com o maior pedaço de cada lado: a orelha é uma peça única, o resto é sobra.
function biggest(m, w, hh, mid) {
  const seen = new Uint8Array(m.length), best = [[], []], st = [];
  for (let i = 0; i < m.length; i++) {
    if (seen[i] || m[i] <= .02) continue;
    const part = []; st.push(i); seen[i] = 1;
    while (st.length) { const k = st.pop(), x = k % w; part.push(k); for (const n of [x ? k - 1 : -1, x < w - 1 ? k + 1 : -1, k - w, k + w]) if (n >= 0 && n < m.length && !seen[n] && m[n] > .02) { seen[n] = 1; st.push(n); } }
    const s = part[0] % w < mid ? 0 : 1; if (part.length > best[s].length) best[s] = part;
  }
  const keep = new Uint8Array(m.length); for (const b of best) for (const k of b) keep[k] = 1;
  for (let i = 0; i < m.length; i++) if (!keep[i]) m[i] = 0;
}
// Alarga o recorte do cabelo para pegar os fios soltos da borda.
function spread(h, m, x0, y0, w, hh, r) {
  let a = new Float32Array(w * hh), b = new Float32Array(w * hh);
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) a[y * w + x] = m[(y + y0) * h.W + x + x0];
  const pass = (s, t, len, count, step, line) => { for (let c = 0; c < count; c++) { const q = []; let head = 0; for (let k = 0; k < len + r; k++) { if (k < len) { const v = s[c * line + k * step]; while (q.length > head && s[c * line + q.at(-1) * step] <= v) q.pop(); q.push(k); } if (k >= r) { while (q[head] < k - 2 * r) head++; t[c * line + (k - r) * step] = s[c * line + q[head] * step]; } } } };
  pass(a, b, w, hh, 1, w); pass(b, a, hh, w, w, 1);
  return a;
}

// ---------------- os cinco cortes ----------------
const FADE = { baixo: [-.02, .72], medio: [.2, 1], alto: [.45, 1.26] };
// flow: para onde o fio penteia. len: comprimento. lift: quanto sai em pé. bend: quão rápido deita.
// over: quem fica por cima (a raiz de onde o cabelo vem cobre a de para onde ele vai).
const CUTS = {
  degrade: { fade: 'medio', skin: .05, len: .56, lift: .52, bend: .26, clump: .34, messy: .5, guides: 2100, kids: 12, wide: .062, mixed: .7,
    flow: (p, j) => [j * .75 - p[0] * .1, -.1, 1], over: p => p[2] - p[1] * .35, grow: p => mix(.6, 1, smooth(-.3, .75, p[2])) * mix(1, .72, smooth(.4, .85, Math.abs(p[0]))) },
  social: { fade: 'baixo', skin: .34, len: .95, lift: .3, bend: .4, clump: .35, messy: .1, guides: 1500, kids: 14, wide: .07, shine: 1.5,
    flow: p => (p[0] < -.46 ? [-.9, -.75, -.35] : [1, .1, -.5]), over: p => (p[0] < -.46 ? p[1] - 3 : -p[0] + p[2] * .4), grow: p => (p[0] < -.46 ? .34 : mix(1, .5, smooth(.5, .95, p[0]))) },
  moicano: { fade: 'alto', skin: .03, len: .5, lift: .9, bend: .07, clump: .55, messy: .34, guides: 1300, kids: 14, wide: .07,
    flow: (p, j) => [-p[0] * 1.6 + j * .3, .5, -.3], over: p => p[2] - Math.abs(p[0]) * .5, grow: p => mix(1, .14, smooth(.26, .78, Math.abs(p[0]))) * mix(.62, 1, smooth(-.9, .5, p[2])) },
  topete: { fade: 'medio', skin: .14, len: .85, lift: .86, bend: .23, clump: .42, messy: .2, guides: 1500, kids: 14, wide: .07, shine: 1.35,
    flow: (p, j) => [p[0] * .25 + j * .16, .1, -1], over: p => p[2] - Math.abs(p[0]) * .6, grow: p => mix(.4, 1, smooth(-.2, .85, p[2])) * mix(1, .3, smooth(.42, .92, Math.abs(p[0]))) },
  cacheado: { fade: 'baixo', skin: .06, len: .5, lift: .6, bend: .2, clump: .1, messy: .9, guides: 1000, kids: 11, wide: .032, curl: .08, mixed: .5, shine: 1.3,
    flow: (p, j) => [p[0] * .6 + j, .05, p[2] * .5 + .35], over: p => p[2] + p[1] * .5, grow: p => mix(.7, 1, smooth(.6, 1.4, p[1])) * mix(1, .6, smooth(.5, .95, Math.abs(p[0]))) },
};
export const hasFade = id => CUTS[id].skin < .3;
export const defaultFade = id => CUTS[id].fade;

export function drawCut(h, id, { fade } = {}) {
  const cut = CUTS[id], r = rng(id.length * 977 + id.charCodeAt(0)), [x0, y0, x1, y1] = h.box, w = x1 - x0, hh = y1 - y0, u = h.hw;
  const [f0, f1] = FADE[fade || cut.fade], T = h.tone;
  // Altura do degradê: desce atrás da orelha e na frente acompanha a têmpora.
  const level = (p, a) => (p[1] / h.sy - f0 + .28 * smooth(95, 150, Math.abs(a)) + .05 * smooth(75, 50, Math.abs(a))) / (f1 - f0);
  const dens = (p, a) => { const l = level(p, a), side = clamp(l); return mix(cut.skin, 1, Math.pow(side, 1.25)); };
  const rooted = (p, a) => p[1] - lineAt(h, a); // > 0 dentro da raiz

  const out = canvasOf(h.W, h.H), g = out.getContext('2d'); g.drawImage(h.photo, 0, 0);
  // 1. couro cabeludo com o degradê
  const img = new ImageData(new Uint8ClampedArray(h.plate.data), w, hh), o = img.data;
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const p = h.cast(x + x0, y + y0); if (!p) continue;
    const a = azimuth(p), e = rooted(p, a); if (e < -.03) continue;
    const i = (y * w + x) * 4, front = smooth(62, 48, Math.abs(a)), k = smooth(mix(-.012, .0, front), mix(.02, .13, front), e) * smooth(0, .03, p[3]), dn = dens(p, a), grain = .82 + r() * .36, n3 = toCam(h, normalAt(h, p));
    const s = clamp(dn * k * mix(grain, 1, dn * dn)) * .97, sh = .55 + .5 * clamp(dot(n3, h.light) * .5 + .5);
    for (let q = 0; q < 3; q++) o[i + q] = mix(o[i + q], mix(T.dark[q], T.mid[q], .35) * sh, s);
  }
  const base = canvasOf(w, hh); base.getContext('2d').putImageData(img, 0, 0); g.drawImage(base, x0, y0);
  g.save(); g.beginPath(); g.rect(x0, y0, w, hh); g.clip(); g.lineCap = 'round'; g.lineJoin = 'round';

  // 2. fios curtos do degradê: ficam mais longos e fechados conforme sobem
  const area = Math.round(70000 * Math.min(1.2, u / SIZE));
  for (let i = 0; i < area; i++) {
    const px = x0 + r() * w, py = y0 + r() * hh, p = h.cast(px, py); if (!p) continue;
    const a = azimuth(p); if (Math.abs(a) < 38) continue;
    const e = rooted(p, a); if (e < 0) continue;
    const l = level(p, a); if (l > 1.45) continue;
    const dn = dens(p, a); if (r() > dn * 1.2 + .1) continue;
    const len = mix(.012, .13, Math.pow(clamp(l / 1.3), 1.4)) * (.7 + r() * .6), n = normalAt(h, p), v = [(r() - .5) * .35, -.8, -.55 + (r() - .5) * .3], c = dot(v, n), t = norm([v[0] - n[0] * c + n[0] * .25, v[1] - n[1] * c, v[2] - n[2] * c]);
    const q = project(h, [p[0] + t[0] * len, p[1] + t[1] * len, p[2] + t[2] * len]), b = r(), col = mix3(T.dark, b > .8 ? T.light : T.mid, b * .55);
    g.strokeStyle = `rgba(${col[0] | 0},${col[1] | 0},${col[2] | 0},${(.12 + dn * .4) * smooth(0, .03, e)})`; g.lineWidth = u * .0055 * (.7 + r() * .7);
    g.beginPath(); g.moveTo(px, py); g.lineTo(q[0], q[1]); g.stroke();
  }
  // 3. a orelha do cliente volta por cima da lateral
  const e2 = canvasOf(w, hh), ei = new ImageData(w, hh), src = h.src.data;
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { const i = y * w + x; if (!h.ear[i]) continue; const j = ((y + y0) * h.W + x + x0) * 4; ei.data[i * 4] = src[j]; ei.data[i * 4 + 1] = src[j + 1]; ei.data[i * 4 + 2] = src[j + 2]; ei.data[i * 4 + 3] = h.ear[i] * 255; }
  e2.getContext('2d').putImageData(ei, 0, 0); g.drawImage(e2, x0, y0);

  // 4. fios longos de cima, em mechas
  const locks = buildLocks(h, cut, r, { level, rooted });
  const layer = canvasOf(w, hh), L = layer.getContext('2d'); L.translate(-x0, -y0); L.lineCap = 'round'; L.lineJoin = 'round';
  paintLocks(h, cut, L, locks, r);
  // sombra do cabelo na testa
  const sw = Math.max(1, Math.round(w / (u * .06))), shh = Math.max(1, Math.round(hh / (u * .06))), sc = canvasOf(sw, shh), sx = sc.getContext('2d'); // reduzir e ampliar desfoca em qualquer navegador
  sx.imageSmoothingQuality = 'high'; sx.drawImage(half(half(layer)), 0, 0, sw, shh); sx.globalCompositeOperation = 'source-in'; sx.fillStyle = '#1a0d08'; sx.fillRect(0, 0, sw, shh);
  g.save(); g.globalAlpha = .4; g.imageSmoothingQuality = 'high'; g.drawImage(sc, x0 - h.light[0] * u * .03, y0 + u * .045, w, hh); g.restore();
  // a sombra não pode escurecer o fundo: devolve o que está fora da cabeça
  g.restore(); restoreOutside(h, g, base, x0, y0, w, hh);
  g.drawImage(layer, x0, y0);
  return out;
}
const half = c => { const o = canvasOf(Math.max(1, c.width >> 1), Math.max(1, c.height >> 1)); o.getContext('2d').drawImage(c, 0, 0, o.width, o.height); return o; };
function restoreOutside(h, g, base, x0, y0, w, hh) {
  const c = canvasOf(w, hh), x = c.getContext('2d'); x.drawImage(base, 0, 0); x.globalCompositeOperation = 'destination-out';
  // recorta rosto, orelhas e crânio, e desenha só o fundo de volta
  const m = new ImageData(w, hh), { face, neck } = h.masks;
  for (let y = 0; y < hh; y++) for (let X = 0; X < w; X++) { const i = y * w + X, j = (y + y0) * h.W + X + x0, p = h.cast(X + x0, y + y0); m.data[i * 4 + 3] = 255 * Math.max(face[j], neck[j], p && p[1] > -.42 ? smooth(0, .035, p[3]) : 0); }
  const mc = canvasOf(w, hh); mc.getContext('2d').putImageData(m, 0, 0); x.drawImage(mc, 0, 0); g.drawImage(c, x0, y0);
}

// Cada mecha tem um fio-guia que nasce no crânio e se curva seguindo o penteado.
function buildLocks(h, cut, r, { level, rooted }) {
  const list = [], SEG = cut.curl ? 22 : 9;
  for (let tries = 0; list.length < cut.guides && tries < cut.guides * 14; tries++) {
    const z = r() * 2 - 1, t = r() * Math.PI * 2, s = Math.sqrt(1 - z * z), p = [s * Math.cos(t) * R[0], z * h.ry + h.cy, s * Math.sin(t) * R[2] + C.z];
    const n = normalAt(h, p), nc = toCam(h, n); if (nc[2] < -.42) continue;
    const a = azimuth(p), e = rooted(p, a), l = level(p, a); if (e < .01 + r() * r() * .075 || l < .72 + r() * .42) continue;
    const near = smooth(.72, 1.35, l), len = cut.len * cut.grow(p) * mix(.22, 1, near) * mix(.75, 1, smooth(0, .12, e)) * (.78 + r() * .44); if (len < .05) continue;
    const j = (r() - .5) * 2, step = len / SEG, pts = [p]; let q = p, dir = null, ph = r() * 6.28, turn = 1.9 + r() * 1.1;
    for (let i = 0; i < SEG; i++) {
      const nn = normalAt(h, q), f = cut.flow(q, j), c = dot(f, nn), tan = norm([f[0] - nn[0] * c, f[1] - nn[1] * c, f[2] - nn[2] * c]);
      dir ||= norm([tan[0] * (1 - cut.lift) + nn[0] * cut.lift + (r() - .5) * cut.messy, tan[1] * (1 - cut.lift) + nn[1] * cut.lift + (r() - .5) * cut.messy, tan[2] * (1 - cut.lift) + nn[2] * cut.lift + (r() - .5) * cut.messy]);
      const b = cut.bend * near; dir = norm([mix(dir[0], tan[0], b), mix(dir[1], tan[1], b) - .012, mix(dir[2], tan[2], b)]);
      q = [q[0] + dir[0] * step, q[1] + dir[1] * step, q[2] + dir[2] * step];
      // nunca entra no crânio
      const k = Math.sqrt((q[0] / R[0]) ** 2 + ((q[1] - h.cy) / h.ry) ** 2 + ((q[2] - C.z) / R[2]) ** 2), min = 1.015 + .05 * near * (i / SEG);
      if (k < min) q = [q[0] * min / k, (q[1] - h.cy) * min / k + h.cy, (q[2] - C.z) * min / k + C.z];
      pts.push(q);
    }
    if (cut.curl) { // cachos: o fio gira em volta do guia
      const rad = cut.curl * mix(.35, 1, near) * (.7 + r() * .6), u = norm(cross(n, [0, 0, 1])), v = cross(n, u);
      for (let i = 1; i < pts.length; i++) { const g = ph + i / SEG * turn * 6.28 * (.5 + len), k = rad * smooth(0, .25, i / SEG), cs = Math.cos(g) * k, sn = Math.sin(g) * k; const o = [u[0] * cs + v[0] * sn, u[1] * cs + v[1] * sn, u[2] * cs + v[2] * sn], f = toCam(h, o); pts[i] = [pts[i][0] + o[0], pts[i][1] + o[1], pts[i][2] + o[2]]; pts[i].k = 1 + clamp((f[2] * .8 + f[1] * .7) / rad, -1, 1) * .75; }
    }
    list.push({ pts, n, near, len, tone: (r() - .5) * .3, key: cut.over(p) + r() * (cut.mixed || .12) });
  }
  return list.sort((a, b) => a.key - b.key);
}
function paintLocks(h, cut, g, locks, r) {
  const u = h.hw, T = h.tone, H = norm([h.light[0], h.light[1], h.light[2] + 1]), css = c => `rgb(${c[0] | 0},${c[1] | 0},${c[2] | 0})`;
  // massa escura por baixo, para não aparecer couro entre as mechas
  g.strokeStyle = css(mix3(T.dark, T.mid, .3)); g.globalAlpha = .85;
  for (const l of locks) { if (l.near < .3) continue; const q = l.pts.map(p => project(h, p)), n = Math.ceil(q.length * .62); g.lineWidth = u * .05 * mix(.45, 1.2, l.near); g.beginPath(); g.moveTo(q[0][0], q[0][1]); for (let i = 1; i < n; i++) g.lineTo(q[i][0], q[i][1]); g.stroke(); }
  g.globalAlpha = 1;
  for (const l of locks) {
    const N = l.pts.length - 1, t1 = norm(cross(l.n, [.3, .2, 1])), t2 = cross(l.n, t1);
    for (let k = 0; k < cut.kids; k++) {
      const a = r() * 6.28, d = Math.sqrt(r()) * cut.wide, ox = Math.cos(a) * d, oy = Math.sin(a) * d, tone = l.tone + (r() - .5) * .5, stop = N * (cut.curl ? .88 + r() * .12 : .55 + r() * .45), thin = u * .0072 * (.55 + r() * .75);
      const bow = (r() - .5) * .05, wv = r() * 6.28, clump = cut.clump * (.5 + r() * .7), fly = !cut.curl && r() < .06 ? .07 : 0;
      let prev = null, pc = null;
      for (let i = 0; i <= stop; i++) {
        const s = i / N, sp = 1 - clump * s, w = bow * Math.sin(s * 4 + wv) * s + fly * s * s, p = l.pts[i], A = ox * sp + w, B = oy * sp + w * .6 + fly * s, q3 = [p[0] + t1[0] * A + t2[0] * B, p[1] + t1[1] * A + t2[1] * B, p[2] + t1[2] * A + t2[2] * B], q = project(h, q3), c = toCam(h, q3);
        if (prev) {
          const tan = norm([c[0] - pc[0], c[1] - pc[1], c[2] - pc[2]]), dl = Math.sqrt(1 - dot(tan, h.light) ** 2), hl = Math.sqrt(Math.max(0, 1 - dot(tan, H) ** 2)), sp2 = (Math.pow(hl, 38) * .5 + Math.pow(hl, 9) * .16) * (cut.shine || 1);
          // parte de cima da cabeça pega mais luz do que a de baixo
          const up = .72 + .4 * smooth(.6, 1.9, q3[1] / h.sy), lit = clamp((.4 + .34 * dl) * up * mix(.72, 1.08, smooth(0, .5, s)) * (1 + tone) * (p.k || 1), 0, 1.2);
          const col = mix3(lit < .5 ? mix3(T.dark, T.mid, lit * 2) : mix3(T.mid, T.light, (lit - .5) * .85), T.light, clamp(sp2 * up * mix(.35, 1, s) * (1 + tone * 1.6) * (p.k || 1)));
          g.strokeStyle = css(col); g.globalAlpha = s > .75 ? .75 : .95; g.lineWidth = thin * mix(1.2, .45, s); g.beginPath(); g.moveTo(prev[0], prev[1]); g.lineTo(q[0], q[1]); g.stroke();
        }
        prev = q; pc = c;
      }
    }
  }
  g.globalAlpha = 1;
}
