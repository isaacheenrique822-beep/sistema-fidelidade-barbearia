// Provador de cortes: tira a foto, mostra os 5 cortes na própria pessoa e deixa comparar.
// Tudo acontece no aparelho. A foto não é enviada nem guardada em lugar nenhum.
import { $, $$, esc } from './api.js';
import { icon } from './icons.js';
import { readHead, drawCut, loadCuts, hasFade, defaultFade } from './cortes.js';

// Leitor de rosto e cabelo (MediaPipe, do Google). São 34 MB: vêm do endereço oficial na primeira vez e ficam guardados
// no aparelho. O terceiro valor é a impressão digital do arquivo: se vier diferente, não é usado.
const FILES = [
  ['https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@1.5.0/wasm/vision_wasm_internal.wasm', 13793926, 'GaUhI/EwEbwQZVbVxA9d7aki4BIg67msypsscpK9ASI='],
  ['https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite', 16371837, 'xnSLElOpkGfvcffibKcQls1Em676jxAZAOojAWUH4OA='],
  ['https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task', 3758596, 'ZBhOIpsmMQe8K4BMZiXbE0H/K7cxh0sLzC/mVE4Lyf8='],
];
const STORE = 'provador-1';
let cuts = null; // recortes de cabelo dos cinco cortes
const TOTAL = FILES.reduce((s, f) => s + f[1], 0);
const BEST = 230, LEAST = 38; // meia largura do rosto, em pixels: tamanho de trabalho e o mínimo aceitável
const FADES = [['baixo', 'Baixo'], ['medio', 'Médio'], ['alto', 'Alto']];
const breathe = () => new Promise(r => setTimeout(r, 30)); // deixa a tela respirar entre um corte e outro

let P = null;       // o que está aberto agora
let engine = null;  // leitor de rosto e cabelo, carregado uma vez

// ---------------- leitor ----------------
const sameFile = async (buf, sum) => !crypto.subtle || btoa(String.fromCharCode(...new Uint8Array(await crypto.subtle.digest('SHA-256', buf)))) === sum;
async function getFile([url, , sum], onBytes) {
  const store = await globalThis.caches?.open(STORE).catch(() => null), kept = await store?.match(url);
  if (kept) { const b = await kept.arrayBuffer(); if (await sameFile(b, sum)) { onBytes(b.byteLength); return b; } await store.delete(url); }
  const r = await fetch(url, { credentials: 'omit', referrerPolicy: 'no-referrer' }); if (!r.ok) throw new Error('rede');
  const parts = [], rd = r.body.getReader();
  for (;;) { const { done, value } = await rd.read(); if (done) break; parts.push(value); onBytes(value.length); }
  const b = await new Blob(parts).arrayBuffer(); if (!await sameFile(b, sum)) throw new Error('arquivo diferente do esperado');
  await store?.put(url, new Response(b)).catch(() => {}); // sem espaço no aparelho: segue, só não guarda
  return b;
}
function loadEngine(onProgress) {
  engine ||= (async () => {
    let got = 0; const step = n => { got += n; engine.report?.(Math.min(.99, got / TOTAL)); };
    const [wasm, hair, points] = await Promise.all([...FILES.map(f => getFile(f, step)), loadCuts().then(c => { cuts = c; })]);
    const { ImageSegmenter, FaceLandmarker } = await import('/visao/vision_bundle.mjs');
    const url = URL.createObjectURL(new Blob([wasm], { type: 'application/wasm' })), fs = { wasmLoaderPath: '/visao/vision_wasm_internal.js', wasmBinaryPath: url };
    const base = b => ({ modelAssetBuffer: new Uint8Array(b), delegate: 'CPU' });
    const seg = await ImageSegmenter.createFromOptions(fs, { baseOptions: base(hair), outputCategoryMask: false, outputConfidenceMasks: true, runningMode: 'IMAGE' });
    const face = await FaceLandmarker.createFromOptions(fs, { baseOptions: base(points), numFaces: 3, runningMode: 'IMAGE' });
    URL.revokeObjectURL(url);
    return { seg, face };
  })();
  engine.report = onProgress;
  engine.catch(() => { engine = null; });
  return engine;
}

const scaled = (src, x, y, w, h, W, H) => { const c = document.createElement('canvas'); c.width = Math.round(W); c.height = Math.round(H); const g = c.getContext('2d', { willReadFrequently: true }); g.imageSmoothingQuality = 'high'; g.drawImage(src, x, y, w, h, 0, 0, c.width, c.height); return c; };
const halfFace = (l, w, h) => Math.hypot((l[127].x - l[356].x) * w, (l[127].y - l[356].y) * h, (l[127].z - l[356].z) * w) / 2;
class Oops extends Error {}

// Acha a pessoa na foto, enquadra a cabeça e separa cabelo, pele e roupa.
async function study(img) {
  const { seg, face } = await engine, iw = img.naturalWidth || img.width, ih = img.naturalHeight || img.height;
  const k0 = Math.min(1, 1280 / Math.max(iw, ih)), small = scaled(img, 0, 0, iw, ih, iw * k0, ih * k0);
  const faces = face.detect(small).faceLandmarks.map(l => ({ l, r: halfFace(l, small.width, small.height) / k0 })).sort((a, b) => b.r - a.r);
  if (!faces.length) throw new Oops('Não achei um rosto nesta foto. Tire de frente, com luz no rosto.');
  const { l, r } = faces[0];
  if (r < LEAST) throw new Oops('O rosto ficou pequeno demais. Chegue mais perto e tire outra.');
  const cx = (l[127].x + l[356].x) / 2 * iw, cy = (l[127].y + l[356].y) / 2 * ih;
  const x0 = Math.max(0, cx - r * 2.6), y0 = Math.max(0, cy - r * 3.1), x1 = Math.min(iw, cx + r * 2.6), y1 = Math.min(ih, cy + r * 3.1), k = Math.min(1.6, BEST / r);
  let photo = scaled(img, x0, y0, x1 - x0, y1 - y0, (x1 - x0) * k, (y1 - y0) * k), pad = Math.max(0, Math.round((r * 2.75 - (cy - y0)) * k));
  // Foto rente à cabeça: abre espaço em cima para o cabelo novo caber.
  if (pad) { const c = scaled(photo, 0, 0, photo.width, 2, photo.width, photo.height + pad); c.getContext('2d').drawImage(photo, 0, pad); photo = c; pad += 2; }
  const lm = face.detect(photo).faceLandmarks[0]; if (!lm) throw new Oops('Não consegui ler o rosto. Tire outra, de frente e sem cortar a cabeça.');
  await breathe();
  const read = c => { const res = seg.segment(c), m = res.confidenceMasks.map(v => v.getAsFloat32Array().slice()); res.close(); return m; }, m = read(photo), W = photo.width, H = photo.height;
  await breathe();
  // Segunda leitura, só da cabeça: o contorno do cabelo e da pele sai com mais detalhe.
  const u = halfFace(lm, W, H), mx = (lm[127].x + lm[356].x) / 2 * W, my = (lm[127].y + lm[356].y) / 2 * H, a0 = Math.max(0, mx - u * 1.7) | 0, b0 = Math.max(0, my - u * 2.6) | 0, a1 = Math.min(W, mx + u * 1.7) | 0, b1 = Math.min(H, my + u * .8) | 0, w = a1 - a0;
  const near = read(scaled(photo, a0, b0, w, b1 - b0, w, b1 - b0));
  for (let y = b0; y < b1; y++) for (let x = a0; x < a1; x++) { const t = Math.max(0, Math.min(1, Math.min(x - a0, a1 - x, y - b0 + 40, b1 - y) / 30)), i = y * W + x, j = (y - b0) * w + x - a0; for (const q of [1, 3]) m[q][i] += (near[q][j] - m[q][i]) * t; }
  const h = readHead(photo, lm, { hair: m[1], neck: m[2], face: m[3], cloth: m[4], other: m[5] }, pad);
  if (pad) photo.getContext('2d').putImageData(h.plate, h.box[0], h.box[1], 0, 0, h.plate.width, pad);
  if (Math.abs(h.yaw) > 48) throw new Oops('O rosto está muito de lado. Vire um pouco mais para a frente.');
  h.tips = tips(h, m, (cy - y0) / r);
  return h;
}
// Avisos que ajudam a foto a ficar melhor. O corte aparece mesmo assim.
function tips(h, m, room) {
  let low = 0, hat = 0, over = 0, seen = 0, hid = 0; const brow = Math.min(h.lm[105].y, h.lm[334].y) * h.H; const step = 3, cell = step * step / (h.hw * h.hw);
  for (let y = 0; y < h.H; y += step) for (let x = 0; x < h.W; x += step) { const i = y * h.W + x, v = (-y - h.O[1]) / h.hw; if (v < -.75 && m[1][i] > .6) low += cell; if (v > .75 && m[5][i] > .5) hat += cell; if (y > brow && h.oval[i] && Math.abs(x - h.O[0]) < h.hw * .75 && v > -.3 && m[1][i] > .5) over += cell; if (y < brow && h.oval[i] && Math.abs(x - h.O[0]) < h.hw * .6) { seen++; if (m[1][i] > .35) hid++; } }
  if (hat > .5) return 'Parece que tem boné ou algo na cabeça. Tire e faça outra foto.';
  if (hid > seen * .5) return 'O cabelo cobre a testa. Jogue para trás e tire outra para o corte ficar fiel.';
  if (over > .012) return 'Tem cabelo caindo no rosto. Jogue para trás e tire outra para ficar limpo.';
  if (low > .25) return 'Cabelo comprido na foto: prenda atrás para o resultado ficar mais fiel.';
  if (room < 1.7) return 'O topo da cabeça ficou perto da borda. Afaste um pouco a câmera.';
  if (Math.min(...h.earSeen) < .02 && Math.max(...h.earSeen) < .05) return 'O cabelo cobre as orelhas. Com elas à mostra, a lateral fica mais fiel.';
  return '';
}

// ---------------- telas ----------------
export function mountProvador(el, { looks, facing = 'environment', title = 'Foto do cliente', onPick = null, pickLabel = 'Quero este corte' }) {
  closeProvador();
  P = { el, looks, facing, title, onPick, pickLabel, stream: null, head: null, cache: new Map(), look: null, fade: {}, run: 0 };
  camera();
  loadEngine().catch(() => {}); // já vai baixando enquanto a pessoa se ajeita
}
export function closeProvador() { if (!P) return; stop(); P.run++; P = null; }
function stop() { P?.stream?.getTracks().forEach(t => t.stop()); if (P) P.stream = null; }

function camera(problem = '') {
  const me = P; stop(); me.head = null; me.cache.clear(); me.look = null; me.fade = {}; me.run++;
  me.el.innerHTML = `<section class="pv"><div class="pv-stage"><video playsinline muted autoplay></video><svg class="pv-guide" viewBox="0 0 100 125" aria-hidden="true"><ellipse cx="50" cy="60" rx="25" ry="35"/></svg><div class="pv-off">${icon('camera')}<b>${esc(me.title)}</b><span>De frente, testa à mostra e com luz no rosto.</span></div></div>
    ${problem ? `<p class="pv-warn" role="alert">${icon('alert')}<span>${esc(problem)}</span></p>` : ''}
    <div class="pv-shot"><button class="pv-side" data-file>${icon('poster')}<span>Galeria</span></button><button class="pv-go" data-shot aria-label="Tirar foto"><i></i></button><button class="pv-side" data-flip>${icon('swap')}<span>Virar</span></button></div>
    <p class="pv-note">A foto fica só neste aparelho. Para maiores de 18 anos, com o ok da pessoa.</p>
    <input type="file" accept="image/*" hidden data-gallery><input type="file" accept="image/*" capture="${me.facing}" hidden data-native></section>`;
  const v = $('video', me.el), stage = $('.pv-stage', me.el), pick = e => { const f = e.target.files[0]; if (f) fromFile(f); };
  $('[data-gallery]', me.el).onchange = pick; $('[data-native]', me.el).onchange = pick;
  $('[data-file]', me.el).onclick = () => $('[data-gallery]', me.el).click();
  $('[data-flip]', me.el).onclick = () => { me.facing = me.facing === 'user' ? 'environment' : 'user'; camera(); };
  // Sem acesso à câmera ao vivo, o botão abre a câmera do próprio celular.
  $('[data-shot]', me.el).onclick = () => { if (!me.stream || !v.videoWidth) return $('[data-native]', me.el).click(); const c = scaled(v, 0, 0, v.videoWidth, v.videoHeight, v.videoWidth, v.videoHeight); stop(); process(c); };
  startCam(me, v, stage);
}
async function startCam(me, v, stage) {
  if (!navigator.mediaDevices?.getUserMedia) return;
  const run = me.run;
  try {
    const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: me.facing, width: { ideal: 1920 }, height: { ideal: 1440 } }, audio: false });
    if (P !== me || me.run !== run) return s.getTracks().forEach(t => t.stop());
    me.stream = s; v.srcObject = s; stage.classList.add('live'); stage.classList.toggle('mirror', me.facing === 'user');
  } catch { /* o botão continua funcionando pela câmera do celular */ }
}
async function fromFile(file) {
  const img = new Image(), url = URL.createObjectURL(file);
  try { img.src = url; await img.decode(); await process(img); }
  catch { if (P) camera('Não consegui abrir essa imagem. Tente outra foto.'); }
  finally { URL.revokeObjectURL(url); }
}

async function process(img) {
  const me = P, run = ++me.run, gone = () => P !== me || me.run !== run; stop();
  const w = img.naturalWidth || img.width, h = img.naturalHeight || img.height, k = Math.min(1, 900 / Math.max(w, h)), prev = scaled(img, 0, 0, w, h, w * k, h * k);
  me.el.innerHTML = '<section class="pv"><div class="pv-stage"><div class="pv-photo"></div><div class="pv-load" role="status"><i></i><b>Lendo o cabelo</b><span></span></div></div></section>';
  $('.pv-photo', me.el).append(prev);
  const say = (b, s = '') => { if (gone()) return; $('.pv-load b', me.el).textContent = b; $('.pv-load span', me.el).textContent = s; };
  try {
    await loadEngine(p => say('Preparando o provador', `${Math.round(p * 100)}%. Só na primeira vez.`));
    say('Lendo o cabelo'); await breathe();
    const head = await study(img); if (gone()) return;
    me.head = head; result();
  } catch (e) {
    if (gone()) return;
    if (!(e instanceof Oops)) console.error(e);
    camera(e instanceof Oops ? e.message : 'Não deu para carregar o provador. Confira a internet e tente de novo.');
  }
}

const keyOf = (id, fade) => `${id}:${hasFade(id) ? fade : ''}`;
const fadeOf = id => P.fade[id] || defaultFade(id);
function render(id) {
  const k = keyOf(id, fadeOf(id));
  if (!P.cache.has(k)) P.cache.set(k, drawCut(P.head, id, cuts[id], { fade: fadeOf(id) }));
  return P.cache.get(k);
}
// Miniatura fechada na cabeça.
function thumb(src) {
  const h = P.head, s = Math.min(h.hw * 3.9, h.W, h.H), x = Math.max(0, Math.min(h.W - s, h.O[0] - s / 2)), y = Math.max(0, Math.min(h.H - s, -h.O[1] - h.hw * 2.35)), c = document.createElement('canvas'); c.width = c.height = 168;
  const g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; g.fillStyle = '#20241f'; g.fillRect(0, 0, 168, 168); g.drawImage(src, x, y, s, s, 0, 0, 168, 168); return c;
}

function result() {
  const me = P, h = me.head;
  me.el.innerHTML = `<section class="pv"><div class="pv-stage"><div class="pv-photo" data-now></div><div class="pv-photo pv-old" data-old aria-hidden="true"></div><input class="pv-range" type="range" min="0" max="100" value="0" aria-label="Comparar antes e depois" hidden><i class="pv-line" hidden></i><span class="pv-tag l" hidden>Antes</span><span class="pv-tag r" hidden>Depois</span></div>
    ${h.tips ? `<p class="pv-warn">${icon('alert')}<span>${esc(h.tips)}</span></p>` : ''}
    <h2 class="pv-h d">Escolha o corte</h2>
    <div class="pv-cuts" role="radiogroup" aria-label="Cortes">${me.looks.map(l => `<button role="radio" aria-checked="false" data-look="${l.id}"><span class="pv-th"></span><b>${esc(l.nome)}</b></button>`).join('')}</div>
    <div class="pv-more" hidden><p data-about></p><div class="pv-fade" role="radiogroup" aria-label="Altura do degradê"><span>Degradê</span>${FADES.map(([v, t]) => `<button role="radio" data-fade="${v}">${t}</button>`).join('')}</div></div>
    <div class="pv-act">${me.onPick ? `<button class="btn btn-red" data-pick disabled>${esc(me.pickLabel)}</button>` : `<button class="btn btn-white" data-save disabled>${icon('share')}Salvar imagem</button>`}<button class="btn btn-ghost" data-again>${icon('camera')}Tirar outra foto</button></div>
    <p class="pv-note">Simulação para ajudar na escolha. O resultado real depende do seu cabelo e do barbeiro.</p></section>`;
  $('[data-now]', me.el).append(h.photo);
  $('[data-old]', me.el).append(scaled(h.photo, 0, 0, h.W, h.H, h.W, h.H));
  $('.pv-stage', me.el).style.setProperty('--foco', `${Math.round(clampPct((-h.O[1] - h.hw * .55) / h.H))}%`);
  $('.pv-cuts', me.el).onclick = e => { const b = e.target.closest('[data-look]'); if (b) choose(b.dataset.look); };
  $('.pv-fade', me.el).onclick = e => { const b = e.target.closest('[data-fade]'); if (b) { me.fade[me.look] = b.dataset.fade; choose(me.look, true); } };
  const range = $('.pv-range', me.el), stage = $('.pv-stage', me.el); range.oninput = () => split(+range.value);
  // Arrastar em qualquer ponto da foto compara antes e depois.
  const drag = e => { if (!me.look) return; const b = stage.getBoundingClientRect(), v = clampPct((e.clientX - b.left) / b.width); me.held = true; range.value = v; split(v); };
  stage.onpointerdown = e => { drag(e); stage.setPointerCapture(e.pointerId); stage.onpointermove = drag; };
  stage.onpointerup = stage.onpointercancel = () => { stage.onpointermove = null; };
  $('[data-again]', me.el).onclick = () => camera();
  if ($('[data-pick]', me.el)) $('[data-pick]', me.el).onclick = () => me.onPick(me.look);
  if ($('[data-save]', me.el)) $('[data-save]', me.el).onclick = save;
  fillThumbs();
}
const clampPct = v => Math.max(0, Math.min(1, v)) * 100;
// Desenha os cinco, um de cada vez, já na cabeça da pessoa.
async function fillThumbs() {
  const me = P, run = me.run;
  for (const l of me.looks) {
    await breathe(); if (P !== me || me.run !== run) return;
    const cv = render(l.id), box = $(`[data-look="${l.id}"] .pv-th`, me.el); box.replaceChildren(thumb(cv)); box.classList.add('rd');
  }
}
async function choose(id, redraw = false) {
  const me = P, run = me.run, l = me.looks.find(x => x.id === id), first = !me.look; me.look = id;
  $$('[data-look]', me.el).forEach(b => { const on = b.dataset.look === id; b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  $('.pv-more', me.el).hidden = false; $('[data-about]', me.el).textContent = l.texto; $('.pv-fade', me.el).hidden = !hasFade(id);
  $$('[data-fade]', me.el).forEach(b => { const on = b.dataset.fade === fadeOf(id); b.classList.toggle('on', on); b.setAttribute('aria-checked', on); });
  if (!me.cache.has(keyOf(id, fadeOf(id)))) { $('.pv-stage', me.el).classList.add('busy'); await breathe(); if (P !== me || me.run !== run || me.look !== id) return; }
  const cv = render(id); $('.pv-stage', me.el).classList.remove('busy');
  $('[data-now]', me.el).replaceChildren(cv);
  if (redraw) $(`[data-look="${id}"] .pv-th`, me.el).replaceChildren(thumb(cv));
  $$('[data-pick],[data-save]', me.el).forEach(b => { b.disabled = false; });
  const range = $('.pv-range', me.el); $$('.pv-range,.pv-line', me.el).forEach(x => { x.hidden = false; });
  if (first) { range.value = 0; split(0); reveal(range); } else split(+range.value);
  // Na primeira escolha, a foto volta para o topo da tela.
  if (first && $('.pv-stage', me.el).getBoundingClientRect().top < 0) $('.pv-stage', me.el).scrollIntoView({ block: 'start', behavior: 'smooth' });
}
// v = quanto da foto antiga aparece, da esquerda para a direita.
function split(v) {
  const s = $('.pv-stage', P.el); s.style.setProperty('--corte', `${v}%`);
  $('.pv-tag.l', P.el).hidden = v < 16; $('.pv-tag.r', P.el).hidden = v > 84 || v === 0;
}
// Passa do antes para o depois uma vez, para a pessoa ver que dá para arrastar.
function reveal(range) {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const me = P, run = me.run, t0 = performance.now(); me.held = false;
  const step = t => { if (P !== me || me.run !== run || me.held) return; const k = Math.min(1, (t - t0) / 900), v = 100 * (1 - k) ** 3; range.value = v; split(v < .5 ? 0 : v); if (k < 1) requestAnimationFrame(step); };
  split(100); requestAnimationFrame(step);
}
async function save() {
  const blob = await new Promise(r => render(P.look).toBlob(r, 'image/jpeg', .92)), name = `corte-${P.look}.jpg`, file = new File([blob], name, { type: 'image/jpeg' });
  if (navigator.canShare?.({ files: [file] }) && matchMedia('(pointer: coarse)').matches) return navigator.share({ files: [file] }).catch(() => {});
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}
