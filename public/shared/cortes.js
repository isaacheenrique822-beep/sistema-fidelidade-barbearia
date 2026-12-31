// Motor do provador: entende a cabeça na foto e encaixa um corte de verdade nela.
//
// 1. Os pontos do rosto dão a posição da cabeça em 3D (giro, inclinação e tamanho).
// 2. O recorte de cabelo, pele e roupa diz onde está a raiz e a cor do cabelo.
// 3. O cabelo antigo sai: vira fundo fora da cabeça e couro cabeludo dentro dela.
// 4. O corte novo é cabelo fotografado (pasta /cortes): gira, estica e muda de cor para combinar com a pessoa,
//    e a lateral some em degradê.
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

// ---------------- entender a cabeça ----------------
// Contorno do rosto por ângulo (0 = testa, 90 = orelha): onde a pele termina e a raiz pode começar.
const EDGE = [[0, 1], [14, .99], [27, .94], [42, .83], [54, .67], [64, .47], [74, .25], [80, .02], [84, -.18], [89, -.2], [93, .2], [108, .12], [116, -.45], [180, -.72]];
const edgeAt = a => { a = Math.abs(a); for (let i = 1; i < EDGE.length; i++) if (a <= EDGE[i][0]) return mix(EDGE[i - 1][1], EDGE[i][1], (a - EDGE[i - 1][0]) / (EDGE[i][0] - EDGE[i - 1][0])); return EDGE.at(-1)[1]; };

export function readHead(photo, lm, masks, pad = 0) {
  const W = photo.width, H = photo.height;
  const P = i => [lm[i].x * W, -lm[i].y * H, -lm[i].z * W], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const L = P(127), Rr = P(356), O = [(L[0] + Rr[0]) / 2, (L[1] + Rr[1]) / 2, (L[2] + Rr[2]) / 2];
  let X = sub(Rr, L); const hw = Math.hypot(...X) / 2; X = norm(X);
  let Y = sub(P(10), P(152)); const k = dot(Y, X); Y = norm([Y[0] - X[0] * k, Y[1] - X[1] * k, Y[2] - X[2] * k]);
  const Z = cross(X, Y), top = dot(sub(P(10), O), Y) / hw;
  const sy = clamp(top, .8, 1.25); // testa mais alta ou mais baixa que a média
  const h = { W, H, hw, O, X, Y, Z, sy, cy: C.y * sy, ry: R[1] * sy, photo, yaw: Math.asin(clamp(Z[0], -1, 1)) * DEG };
  h.masks = masks; h.lm = lm; h.pad = pad;
  h.box = [Math.max(0, Math.floor(O[0] - hw * 2.5)), Math.max(0, Math.floor(-O[1] - hw * 2.9)), Math.min(W, Math.ceil(O[0] + hw * 2.5)), Math.min(H, Math.ceil(-O[1] + hw * 2.6))];
  h.src = photo.getContext('2d', { willReadFrequently: true }).getImageData(0, 0, W, H);
  h.oval = ovalMask(h); h.person = personMask(h);
  h.cast = (x, y) => { const k = at(h.person, h, x, y); if (k < .5) return null; const p = castJoin(h, x, y); if (p) p[3] = Math.min(p[3], (k - .5) * .09); return p; };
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
function personMask(h) { const { hair, face, neck, other } = h.masks, m = new Float32Array(h.W * h.H); for (let i = 0; i < m.length; i++) m[i] = Math.min(1, hair[i] + face[i] + neck[i] + (other ? other[i] : 0)); return m; }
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
  const [x0, y0, x1, y1] = h.box, w = x1 - x0, hh = y1 - y0, n = w * hh, d = h.src.data, { hair, face, other } = h.masks, r = rng(7);
  const grow = spread(h, hair, x0, y0, w, hh, Math.round(h.hw * .075)), near = spread(h, hair, x0, y0, w, hh, Math.max(1, Math.round(h.hw * .03))), wide = soften(spread(h, hair, x0, y0, w, hh, Math.round(h.hw * .17)), w, hh, Math.round(h.hw * .07));
  const bg = new Float32Array(n * 3), ba = new Float32Array(n), sk = new Float32Array(n * 3), sa = new Float32Array(n), ear = new Float32Array(n);
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, j = (y + y0) * h.W + x + x0, v = (-(y + y0) - h.O[1]) / h.hw;
    for (let q = 0; q < 3; q++) bg[i * 3 + q] = sk[i * 3 + q] = d[j * 4 + q];
    if (grow[i] < .04 && face[j] < .2 && y + y0 >= (h.pad || 0)) ba[i] = 1;
    // Pele limpa, longe da sombra que o cabelo faz na testa.
    const hx = Math.abs((x + x0 - h.O[0]) / h.hw); // sem olho, sobrancelha nem boca
    if (face[j] > .9 && wide[i] < .12 && v > -.75 && (v > .68 || v < -.08 || (hx > .74 && d[j * 4] * .3 + d[j * 4 + 1] * .59 + d[j * 4 + 2] * .11 > lum(h.skin) * .55)) && !(v < -.5 && hx < .5)) sa[i] = 1;
    ear[i] = h.oval[j] || hx < .92 || v > .42 || v < -.8 ? 0 : smooth(.35, .75, face[j]) * (1 - smooth(.3, .65, hair[j]));
  }
  biggest(ear, w, hh, h.O[0] - x0); h.ear = ear; joinEars(h, ear, w, hh);
  // Pedaço solto de orelha, quase toda tampada: some junto com o cabelo.
  const lost = new Uint8Array(n); for (let i = 0; i < n; i++) if (ear[i] > 0 && h.earSeen[(i % w) + x0 < h.O[0] ? 0 : 1] < .035) lost[i] = 1;
  if (lost.includes(1)) { const g = spread({ W: w }, Float32Array.from(lost), 0, 0, w, hh, Math.round(h.hw * .04)); for (let i = 0; i < n; i++) if (g[i] > .5 && !h.oval[(((i / w) | 0) + y0) * h.W + (i % w) + x0]) { lost[i] = 1; ear[i] = 0; ba[i] = 0; } else lost[i] = 0; }
  // Vão entre a orelha e o rosto: ali tem pele na sombra, nunca fundo.
  const tuck = new Uint8Array(n); for (let y = 0; y < hh; y++) for (const st of [-1, 1]) { let far = -1; const mid = (h.O[0] - x0) | 0; for (let k = 0; ; k++) { const x = mid + st * k; if (x < 0 || x >= w) break; if (ear[y * w + x] > .5) far = k; } for (let k = 0; k < far; k++) { const i = y * w + mid + st * k; if (!h.oval[(y + y0) * h.W + mid + st * k + x0]) tuck[i] = 1; } }
  const above = browLine(h);
  // Sem testa limpa à vista (franja inteira): vale a pele do rosto todo.
  if (sa.reduce((a, v) => a + v, 0) < h.hw * h.hw * .04) for (let i = 0; i < n; i++) { const j = (((i / w) | 0) + y0) * h.W + (i % w) + x0; if (face[j] > .95 && h.oval[j] && grow[i] < .1) sa[i] = 1; }
  fillFrom(w, hh, bg, ba); fillFrom(w, hh, sk, sa);
  const out = new ImageData(w, hh), o = out.data, M = new Float32Array(n), F = new Float32Array(n * 3), on = new Float32Array(n), up = new Float32Array(n);
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, j = (y + y0) * h.W + x + x0, p = h.cast(x + x0, y + y0);
    // Perto da sobrancelha só sai o que é cabelo mesmo; na testa sai também a sombra da franja.
    const free = p && face[j] > .3 ? smooth(.02, .07, (above(x + x0) - y - y0) / h.hw) : 1;
    // Na têmpora só sai o que é cabelo: pele, sobrancelha e haste dos óculos ficam como estão.
    const brow = smooth(.88, .72, Math.abs((x + x0 - h.O[0]) / h.hw)), skinHere = smooth(.2, .5, face[j]), keep = other ? 1 - smooth(.3, .6, other[j]) : 1;
    let m = lost[i] || y + y0 < (h.pad || 0) ? 1 : Math.max(smooth(.25, .6, hair[j]), smooth(.15, .6, near[i]), smooth(.03, .5, grow[i]) * free * mix(1, brow, skinHere));
    if (p) m = Math.max(m, smooth(.0, .9, wide[i]) * free * brow * (ear[i] > .3 ? 0 : 1));
    M[i] = m * keep;
    let f = [bg[i * 3], bg[i * 3 + 1], bg[i * 3 + 2]];
    if (!p && tuck[i]) { f = [sk[i * 3] * .72, sk[i * 3 + 1] * .66, sk[i * 3 + 2] * .62]; on[i] = 1; }
    if (p) {
      // A pele do topo repete o tom da testa e escurece ao virar para o lado.
      const nz = toCam(h, normalAt(h, p)), e = p[1] - lineAt(h, azimuth(p)), a = smooth(0, .035, p[3]) * (p[1] > -.42 ? 1 : 0), sh = mix(1, .66 + .34 * Math.pow(clamp(nz[2]), .55), smooth(-.1, .6, e));
      // pele na sombra fica mais quente, não cinza
      f = mix3(f, [sk[i * 3] * Math.pow(sh, .75), sk[i * 3 + 1] * sh, sk[i * 3 + 2] * Math.pow(sh, 1.15)], a); on[i] = a; up[i] = e;
    }
    F.set(f, i * 3);
  }
  // A pele nova herda a luz da pele de verdade em volta: a diferença na borda se espalha para dentro e a emenda some.
  const D = new Float32Array(n * 3), da = new Float32Array(n), edge = spread({ W: w }, M, 0, 0, w, hh, Math.max(2, Math.round(h.hw * .05)));
  for (let i = 0; i < n; i++) {
    const j = (((i / w) | 0) + y0) * h.W + (i % w) + x0;
    if (on[i] > .9 && up[i] > .3) da[i] = 1; // no alto da cabeça já vale a sombra calculada
    else if (on[i] > .5 && M[i] < .08 && edge[i] > .3 && face[j] > .8 && ear[i] < .1) {
      // na testa a borda está na sombra do cabelo que saiu: herda só um pouco
      const least = mix(.9, .5, smooth(.6, .85, Math.abs(((i % w) + x0 - h.O[0]) / h.hw))); da[i] = 1;
      for (let q = 0; q < 3; q++) D[i * 3 + q] = clamp(d[j * 4 + q] / Math.max(8, F[i * 3 + q]), least, 1.18) - 1;
    }
  }
  if (da.includes(1)) fillFrom(w, hh, D, da);
  const tex = skinDetail(h);
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, j = (y + y0) * h.W + x + x0, m = M[i], g = (r() - .5) * 6, t = tex(x, y);
    for (let q = 0; q < 3; q++) {
      const f = mix(F[i * 3 + q] + g, F[i * 3 + q] * (1 + D[i * 3 + q]) * (1 + t) + g * .3, on[i]);
      o[i * 4 + q] = m > 0 ? mix(d[j * 4 + q], f, m) : d[j * 4 + q];
    }
    o[i * 4 + 3] = 255;
  }
  return out;
}
// Poros da testa da própria pessoa, para a pele nova não ficar lisa. Devolve quanto clarear ou escurecer em cada ponto.
function skinDetail(h) {
  const u = h.hw, s = Math.max(8, Math.round(u * .34)), cx = Math.round(h.O[0] - s / 2), cy = Math.round((h.lm[9].y * h.H) - s * .75), d = h.src.data, L = new Float32Array(s * s), B = new Float32Array(s * s), k = Math.max(2, Math.round(u * .012));
  if (cx < 0 || cy < 0 || cx + s >= h.W || cy + s >= h.H) return () => 0;
  let dirty = 0;
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { const j = (y + cy) * h.W + x + cx; L[y * s + x] = d[j * 4] * .3 + d[j * 4 + 1] * .59 + d[j * 4 + 2] * .11; if (h.masks.hair[j] > .15 || h.masks.face[j] < .8) dirty++; }
  if (dirty > s * s * .04) return () => 0; // franja na frente: não dá para copiar
  for (let y = 0; y < s; y++) for (let x = 0; x < s; x++) { let t = 0, c = 0; for (let b = Math.max(0, y - k); b <= Math.min(s - 1, y + k); b++) for (let a = Math.max(0, x - k); a <= Math.min(s - 1, x + k); a++) { t += L[b * s + a]; c++; } B[y * s + x] = clamp(L[y * s + x] / Math.max(8, t / c) - 1, -.035, .035); }
  const fold = v => { v %= 2 * s; return v < s ? v : 2 * s - 1 - v; };
  return (x, y) => B[fold(y) * s + fold(x)];
}
// Onde nasce cabelo, ponto a ponto. Na frente vale a linha lida na testa; na têmpora, o recorte do próprio cabelo da pessoa.
function rootMap(h) {
  if (h.root) return h.root; const [x0, y0, x1, y1] = h.box, w = x1 - x0, hh = y1 - y0, n = w * hh, k = new Float32Array(n), A = h.az = new Float32Array(n).fill(999), Yy = h.py = new Float32Array(n), E = h.edge = new Float32Array(n), hair = spread(h, h.masks.hair, x0, y0, w, hh, Math.max(1, Math.round(h.hw * .016)));
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const p = h.cast(x + x0, y + y0); if (!p) continue; const i = y * w + x, a = azimuth(p), b = Math.abs(a), e = p[1] - lineAt(h, a), front = smooth(62, 48, b); A[i] = a; Yy[i] = p[1]; E[i] = p[3];
    const j = (y + y0) * h.W + x + x0, own = smooth(.15, .6, hair[i]) * smooth(36, 48, b) * (h.oval[j + Math.round(Math.sign(x + x0 - h.O[0]) * h.hw * .05)] ? 0 : 1);
    k[i] = Math.max(smooth(mix(-.03, 0, front), mix(.05, .15, front), e), own);
  }
  // Largura real da cabeça em cada altura, comparada com a do crânio médio: o cabelo novo encosta na pessoa, não no molde.
  h.fit = [0, 1].map(s => {
    const st = s ? 1 : -1, mid = Math.round(h.O[0]) - x0, raw = new Float32Array(hh).fill(1); let last = 1;
    for (let y = hh - 1; y >= 0; y--) { let own = 0, egg = 0; for (let k = 0; ; k++) { const x = mid + st * k; if (x < 0 || x >= w) break; if (A[y * w + x] !== 999) own = k; if (cast(h, x + x0, y + y0)) egg = k; } if (own > h.hw * .5 && egg > h.hw * .5) last = clamp(egg / own, 1, 1.4); raw[y] = last; }
    const r = Math.round(h.hw * .12); return raw.map((_, y) => { let t = 0, n = 0; for (let k = Math.max(0, y - r); k <= Math.min(hh - 1, y + r); k++) { t += raw[k]; n++; } return t / n; });
  });
  return h.root = soften(k, w, hh, Math.max(1, Math.round(h.hw * .014)));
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
  const [x0, y0] = h.box, u = h.hw, c = canvasOf(w, hh), g = c.getContext('2d', { willReadFrequently: true }); h.earSeen = [0, 0]; h.earTop = [null, null]; g.fillStyle = '#fff';
  for (const s of [0, 1]) {
    let top = 1e9, bot = -1, tx = 0, bx = 0;
    for (let y = 0; y < hh; y++) { const v = (-(y + y0) - h.O[1]) / u; if (v > .55 || v < -.65) continue; for (let x = 0; x < w; x++) { if ((x + x0 < h.O[0] ? 0 : 1) !== s || ear[y * w + x] < .6) continue; h.earSeen[s] += 1 / (u * u); if (y < top) { top = y; tx = x; } if (y > bot) { bot = y; bx = x; } } }
    h.earTop[s] = h.earSeen[s] < .03 ? null : (-(top + y0) - h.O[1]) / u; if (h.earSeen[s] < .03) continue;
    const mid = h.O[0] - x0, cy = -h.O[1] - y0, up = top - u * .02, a = edgeX(h, s, up + y0) - x0;
    const inner = s ? Math.min : Math.max;
    g.beginPath(); g.moveTo(mid, up); g.lineTo(a, up); g.quadraticCurveTo(mix(a, tx, .35), top, tx, top + u * .05); g.lineTo(inner(tx, bx), mix(top, bot, .5)); g.lineTo(bx, bot); g.lineTo(mid, Math.min(bot, cy + u * .3)); g.closePath(); g.fill();
  }
  h.join = g.getImageData(0, 0, w, hh).data; h.joinW = w; h.joinH = hh;
  // quanto da orelha estava debaixo do cabelo
  h.earHid = [0, 0]; for (let i = 0; i < w * hh; i++) if (h.join[i * 4 + 3] > 128) { const x = (i % w) + x0, y = ((i / w) | 0) + y0; if (h.masks.hair[y * h.W + x] > .5 && !h.oval[y * h.W + x]) h.earHid[x < h.O[0] ? 0 : 1] += 1 / (u * u); }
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
// Trechos da lateral, da pele até o cabelo cheio, na altura da cabeça.
const FADE = { baixo: [-.25, .28], medio: [.04, .68], alto: [.34, 1.02] };
const CUTS = {
  degrade: { fade: 'medio', fringe: true },
  social: { fade: 'baixo', soft: true },
  moicano: { fade: 'alto' },
  topete: { fade: 'medio' },
  cacheado: { fade: 'medio', fringe: true },
};
const SHELL = 1.12, EAR = .02; // volume médio do cabelo e altura normal do topo da orelha
export const hasFade = id => id in CUTS;
export const defaultFade = id => CUTS[id].fade;

// Recortes de cabelo real, com a posição da cabeça de onde cada um saiu.
let ready = null;
export function loadCuts() {
  ready ||= (async () => {
    const meta = await (await fetch('/cortes/medidas.json')).json(), all = {};
    await Promise.all(Object.keys(meta).map(async id => {
      const img = new Image(); img.src = `/cortes/${id}.webp`; await img.decode();
      const c = canvasOf(img.naturalWidth, img.naturalHeight), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(img, 0, 0);
      all[id] = { w: c.width, h: c.height, data: x.getImageData(0, 0, c.width, c.height).data, ref: { ...meta[id], cy: C.y * meta[id].sy, ry: R[1] * meta[id].sy } };
    }));
    return all;
  })();
  ready.catch(() => { ready = null; });
  return ready;
}
const half = c => { const o = canvasOf(Math.max(1, c.width >> 1), Math.max(1, c.height >> 1)); o.getContext('2d').drawImage(c, 0, 0, o.width, o.height); return o; };

// Ponto da cabeça atrás de um pixel, contando o volume do cabelo. Fora da cabeça, vale o plano que passa pelo meio dela.
function reach(h, px, py) {
  const a = (px - h.O[0]) / h.hw, b = (-py - h.O[1]) / h.hw, { X, Y, Z } = h, r = [R[0] * SHELL, h.ry * SHELL, R[2] * SHELL];
  const o = [a * X[0] + b * X[1], a * Y[0] + b * Y[1] - h.cy, a * Z[0] + b * Z[1] - C.z], d = [X[2], Y[2], Z[2]];
  let A = 0, B = 0, D = -1; for (let i = 0; i < 3; i++) { const q = 1 / (r[i] * r[i]); A += d[i] * d[i] * q; B += o[i] * d[i] * q; D += o[i] * o[i] * q; }
  const disc = B * B - A * D, t = (-B + Math.sqrt(Math.max(0, disc))) / A;
  return [o[0] + d[0] * t, o[1] + d[1] * t + h.cy, o[2] + d[2] * t + C.z];
}
// Cor do cabelo do cliente, medida só no miolo: na borda entra pele e fundo.
function hairTone(h) {
  const { hair } = h.masks, [x0, y0, x1, y1] = h.box, w = x1 - x0, hh = y1 - y0, d = h.src.data, inv = new Float32Array(h.W * h.H); for (let i = 0; i < inv.length; i++) inv[i] = 1 - hair[i];
  const near = spread(h, inv, x0, y0, w, hh, Math.round(h.hw * .06)), px = [];
  for (let y = 0; y < hh; y += 2) for (let x = 0; x < w; x += 2) { const v = (-(y + y0) - h.O[1]) / h.hw; if (near[y * w + x] > .12 || v < .1) continue; const j = ((y + y0) * h.W + x + x0) * 4; px.push([d[j], d[j + 1], d[j + 2]]); }
  if (px.length < 150) return null; // careca, raspado ou cabelo tampado: fica a cor lida na sobrancelha
  px.sort((a, b) => lum(a) - lum(b)); const pc = q => { const i = Math.floor(px.length * q), k = px.slice(Math.max(0, i - px.length * .03 | 0), i + (px.length * .03 | 0) + 1); return k.reduce((s, c) => [s[0] + c[0], s[1] + c[1], s[2] + c[2]], [0, 0, 0]).map(v => v / k.length); };
  return [.04, .25, .5, .8, .97].map(pc);
}
// Curva de tom: os claros e escuros da foto de referência viram os do cabelo do cliente.
function toneMap(tom, h) {
  const own = h.own ??= hairTone(h) || [h.tone.dark, mix3(h.tone.dark, h.tone.mid, .5), h.tone.mid, mix3(h.tone.mid, h.tone.light, .5), h.tone.light], M = Math.max(6, lum(own[2])), hue = own[2].map((v, i) => (v * .6 + (own[1][i] + own[3][i]) * .2) / Math.max(4, lum(own[2]) * .6 + (lum(own[1]) + lum(own[3])) * .2));
  // metade do contraste vem da foto do cliente, metade do corte
  const ys = tom.map((t, k) => { const c = lum(own[k]), f = M * Math.pow((t + 6) / (tom[2] + 6), .95), y = Math.pow(Math.max(2, c), .5) * Math.pow(Math.max(2, f), .5) + [0, 1, 3, 7, 14][k] * smooth(60, 25, M); const s = k > 2 ? .95 - (k - 3) * .15 : 1; return hue.map(v => Math.min(255, y * mix(1, v, s))); });
  const xs = [0, ...tom, 255], Y = [ys[0].map(v => v * .5), ...ys, ys[4].map(v => Math.min(255, v * 1.35 + 8))], lut = new Uint8ClampedArray(768);
  for (let v = 0, k = 0; v < 256; v++) { while (k < xs.length - 2 && v > xs[k + 1]) k++; const c = mix3(Y[k], Y[k + 1], clamp((v - xs[k]) / (xs[k + 1] - xs[k] || 1))); lut.set(c, v * 3); }
  return { lut, ys };
}
// O que só depende da cabeça é calculado uma vez e serve para todos os cortes.
function prepare(h) {
  if (h.pts) return; rootMap(h); const [x0, y0, x1, y1] = h.box, w = x1 - x0, hh = y1 - y0, P = h.pts = new Float32Array(w * hh * 5), S = h.shade = new Float32Array(w * hh);
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const i = y * w + x, X = x + x0 - h.O[0], p = reach(h, h.O[0] + X * h.fit[X < 0 ? 0 : 1][y], y + y0), a = azimuth(p); P.set([p[0], p[1], p[2], a, lineAt(h, a)], i * 5);
    if (h.az[i] !== 999) S[i] = .6 + .5 * clamp(dot(toCam(h, normalAt(h, h.cast(x + x0, y + y0))), h.light) * .5 + .5);
  }
  h.grain = grain(w, hh, rng(11));
}
export function drawCut(h, id, asset, { fade } = {}) {
  prepare(h);
  const cut = CUTS[id], ref = asset.ref, { lut, ys: tones } = toneMap(ref.tom, h), stub = mix3(tones[1], tones[2], .75), [x0, y0, x1, y1] = h.box, w = x1 - x0, hh = y1 - y0, u = h.hw, [f0, f1] = FADE[fade || cut.fade];
  const { root, az, py: py0, edge, pts, shade } = h;
  // Orelha meio tampada na foto: o degradê desce até onde ela aparece.
  const drop = h.earTop.map((t, s) => (t == null ? .3 : clamp(EAR - t, 0, .2) + .3 * smooth(.012, .035, h.earHid[s])));
  const level = (y1, a) => (y1 / h.sy + drop[a < 0 ? 0 : 1] * smooth(60, 85, Math.abs(a)) - f0 + .3 * smooth(95, 150, Math.abs(a)) + .04 * smooth(75, 50, Math.abs(a))) / (f1 - f0);
  const out = canvasOf(h.W, h.H), g = out.getContext('2d'); g.drawImage(h.photo, 0, 0);
  // 1. couro cabeludo com a sombra do cabelo raspado
  const img = new ImageData(new Uint8ClampedArray(h.plate.data), w, hh), o = img.data, noise = h.grain;
  for (let i = 0; i < w * hh; i++) {
    const a = az[i]; if (a === 999 || root[i] < .01) continue;
    const k = root[i] * smooth(0, .03, edge[i]), dn = mix(.07, .97, Math.pow(clamp(level(py0[i], a) * .95 + .05), 1.25)), nz = noise[i], s = clamp(dn * k * mix(1 + nz * .55, 1, dn)) * .95;
    const sh = shade[i];
    for (let q = 0; q < 3; q++) o[i * 4 + q] = mix(o[i * 4 + q], stub[q] * (1 + nz * .25) * sh, s);
  }
  const base = canvasOf(w, hh); base.getContext('2d').putImageData(img, 0, 0); g.drawImage(base, x0, y0);
  // 2. a orelha do cliente por cima da lateral
  const ei = new ImageData(w, hh), src = h.src.data; for (let i = 0; i < w * hh; i++) if (h.ear[i]) { const j = ((((i / w) | 0) + y0) * h.W + (i % w) + x0) * 4; ei.data[i * 4] = src[j]; ei.data[i * 4 + 1] = src[j + 1]; ei.data[i * 4 + 2] = src[j + 2]; ei.data[i * 4 + 3] = h.ear[i] * 255; }
  const ec = canvasOf(w, hh); ec.getContext('2d').putImageData(ei, 0, 0); g.drawImage(ec, x0, y0);
  // 3. o cabelo da foto, encaixado na cabeça e na cor do cliente
  const S = asset.data, aw = asset.w, ah = asset.h, li = new ImageData(w, hh), L = li.data, ky = ref.sy / h.sy, turned = Math.abs(h.yaw) > 6, tip = (h.earTop[h.Z[0] > 0 ? 1 : 0] ?? 0) - .02;
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) {
    const n = (y * w + x) * 5, p = [pts[n], pts[n + 1], pts[n + 2]]; if (p[1] < -.5) continue;
    const a = pts[n + 3], front = smooth(60, 36, Math.abs(a)), ln = pts[n + 4] * ky; let py = p[1] * ky;
    if (!cut.fringe) { const dl = clamp(lineAt(ref, a) - ln, -.22, .22); py += dl * front * (1 - smooth(ln + .05, ln + 1.1, py)); }
    const q = project(ref, [p[0], py, p[2]]), fx = q[0], fy = q[1]; if (fx < 0 || fy < 0 || fx >= aw - 1 || fy >= ah - 1) continue;
    const ix = fx | 0, iy = fy | 0, tx = fx - ix, ty = fy - iy, k = (iy * aw + ix) * 4, w0 = (1 - tx) * (1 - ty), w1 = tx * (1 - ty), w2 = (1 - tx) * ty, w3 = tx * ty;
    let al = (S[k + 3] * w0 + S[k + 7] * w1 + S[k + 4 * aw + 3] * w2 + S[k + 4 * aw + 7] * w3) / 255; if (al < .01) continue;
    const at = j => S[j] * .3 + S[j + 1] * .59 + S[j + 2] * .11, v = at(k) * w0 + at(k + 4) * w1 + at(k + 4 * aw) * w2 + at(k + 4 * aw + 4) * w3;
    const i = y * w + x, side = smooth(46, 66, Math.abs(a)), l = level(p[1], a), nz = noise[i], inside = az[i] !== 999 ? smooth(0, .12, edge[i]) : 0;
    // no degradê o fio encurta até virar só sombra no couro
    al *= mix(1, smooth(.5, 1.15, l + nz * .14), side) * (1 - h.ear[i]) * mix(1, smooth(.05, .5, root[i]), inside * (cut.fringe ? smooth(50, 60, Math.abs(a)) : 1));
    // do lado de lá do rosto virado, nada pendura abaixo do topo da orelha
    if (turned && az[i] === 999 && (x + x0 - h.O[0]) * h.Z[0] > 0) al *= smooth(tip, tip + .14, (-(y + y0) - h.O[1]) / u);
    if (al <= .01) continue; const b = clamp(mix(v, mix(ref.tom[1], ref.tom[2], .55) + (v - ref.tom[2]) * .22, side * smooth(1.7, 1, l)) + .5 | 0, 0, 255) * 3; L[i * 4] = lut[b]; L[i * 4 + 1] = lut[b + 1]; L[i * 4 + 2] = lut[b + 2]; L[i * 4 + 3] = al * 255;
  }
  if (Math.abs(h.yaw) > 4) closeGap(h, L, o, g, stub, (y1, a) => clamp(level(y1, a) * .95 + .05));
  const layer = canvasOf(w, hh); layer.getContext('2d').putImageData(li, 0, 0);
  // 4. sombra do cabelo na testa, só sobre a pele
  const sw = Math.max(1, Math.round(w / (u * .05))), sh = Math.max(1, Math.round(hh / (u * .05))), sc = canvasOf(sw, sh), sx = sc.getContext('2d'); sx.imageSmoothingQuality = 'high'; sx.drawImage(half(half(layer)), 0, 0, sw, sh); sx.globalCompositeOperation = 'source-in'; sx.fillStyle = '#1a0d08'; sx.fillRect(0, 0, sw, sh);
  const sk = canvasOf(w, hh), kx = sk.getContext('2d'); kx.imageSmoothingQuality = 'high'; kx.drawImage(sc, -h.light[0] * u * .03, u * .05, w, hh); kx.globalCompositeOperation = 'destination-in'; kx.drawImage(headMask(h), 0, 0);
  g.globalAlpha = cut.fringe ? .5 : .28; g.drawImage(sk, x0, y0); g.globalAlpha = 1;
  g.drawImage(layer, x0, y0);
  return out;
}
// Rosto virado: no lado de lá sobra fundo entre a testa e o cabelo novo. Esse vão vira lateral da cabeça.
function closeGap(h, L, o, g, stub, dense) {
  const [x0, y0, x1, y1] = h.box, w = x1 - x0, hh = y1 - y0, u = h.hw, st = h.Z[0] > 0 ? 1 : -1, mid = Math.round(h.O[0]) - x0, A = new Float32Array(w * hh), T = new Float32Array(w * hh * 3), far = Math.round(u * .4), low = (h.earTop[st > 0 ? 1 : 0] ?? 0) - .02;
  for (let y = 0; y < hh; y++) {
    const v = (-(y + y0) - h.O[1]) / u; if (v > 1.5 || v < low) continue;
    let e = -1; for (let k = 0; ; k++) { const x = mid + st * k; if (x < 0 || x >= w) break; if (h.az[y * w + x] !== 999 || h.oval[(y + y0) * h.W + x + x0]) e = k; }
    if (e < 0) continue;
    let most = 0; const n = Math.min(e + far, st > 0 ? w - 1 - mid : mid), k0 = Math.max(0, e - Math.round(u * .03)), c = (y * w + mid + st * k0) * 4, fade = smooth(1.5, 1.25, v) * smooth(low, low + .14, v) * smooth(4, 8, Math.abs(h.yaw));
    for (let k = n; k > k0; k--) {
      const i = y * w + mid + st * k, q = i * 5; most = Math.max(most, L[i * 4 + 3] / 255); if (h.az[i] !== 999 || h.oval[(y + y0) * h.W + mid + st * k + x0]) { if (k < e - 1) break; }
      A[i] = smooth(.05, .4, most) * fade * (1 - h.ear[i]); const t = dense(h.pts[q + 1], h.pts[q + 3]) * .9; for (let z = 0; z < 3; z++) T[i * 3 + z] = mix(o[c + z] * .8, stub[z] * .75, t);
    }
  }
  const F = soften(A, w, hh, Math.max(1, Math.round(u * .015))), im = new ImageData(w, hh);
  for (let i = 0; i < w * hh; i++) if (F[i] > .01 && A[i] > 0) { for (let z = 0; z < 3; z++) im.data[i * 4 + z] = T[i * 3 + z]; im.data[i * 4 + 3] = Math.max(F[i], A[i] * .9) * 255; }
  const c = canvasOf(w, hh); c.getContext('2d').putImageData(im, 0, 0); g.drawImage(c, x0, y0);
}
function headMask(h) {
  if (h.headMask) return h.headMask; const [x0, y0, x1, y1] = h.box, w = x1 - x0, hh = y1 - y0, m = new ImageData(w, hh);
  for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { const j = (y + y0) * h.W + x + x0, p = h.cast(x + x0, y + y0); m.data[(y * w + x) * 4 + 3] = 255 * Math.max(h.masks.face[j], p && p[1] > .2 ? smooth(0, .04, p[3]) : 0); }
  h.headMask = canvasOf(w, hh); h.headMask.getContext('2d').putImageData(m, 0, 0); return h.headMask;
}
// Granulado fino e alongado para baixo, como cabelo raspado.
function grain(w, hh, r) {
  const a = new Float32Array(w * hh); for (let i = 0; i < a.length; i++) a[i] = r() * 2 - 1;
  const b = new Float32Array(w * hh); for (let y = 0; y < hh; y++) for (let x = 0; x < w; x++) { let s = 0; for (let k = 0; k < 4; k++) s += a[Math.min(hh - 1, y + k) * w + x]; b[y * w + x] = clamp(s * .5, -1, 1); }
  return b;
}
