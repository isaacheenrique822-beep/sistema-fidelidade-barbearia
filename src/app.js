// Aplicação (API + telas). Usada pelo servidor local (src/server.js) e pelo Vercel (api/index.js).
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import QRCode from 'qrcode';
import { VERCEL, DEMO } from './ambiente.js';
import { db, dbMissing } from './db.js';
import { ramo, LEVELS, TRAIL, RULES, LOOKS, GAMES, gameById, serviceById } from './ramo.js';
import { signToken, readToken, hashCode, randomDigits, randomSecret, randomCode, qrFor, parseScan, checkPassword, hashPassword, passVersion, keyHash, secretMissing } from './security.js';
import { send, isConsoleDriver } from './messaging.js';
import { getSettings, saveSettings, servicesWith, gamesOn, quietText } from './settings.js';
import { RuleError, summary, history, pulse, claim, conclude, undoVisit, usableRewards, price, welcomeReferred, loadHistory, fold, firstName } from './jogo.js';
import { days, slots, book, cancelByCustomer, sawMove, setStatus, dayBoard } from './agenda.js';
import { overview, customersState, gamesReport } from './metrics.js';
import { ensureSeed, prepareDemo, demoPeople, wipeDemo } from './seed.js';
import { now, clock, localParts, WEEK, HOUR, MIN } from './relogio.js';

const HTTPS = VERCEL || process.env.NODE_ENV === 'production';
export { DEMO };
// Sem WhatsApp ligado, o código de confirmação aparece na tela. Só em teste.
const SHOW_CODE = isConsoleDriver() && (DEMO || !HTTPS);

let initPromise;
export function init() {
  initPromise ||= (async () => {
    if (dbMissing) { const e = new RuleError('Falta conectar o banco: crie um Turso e coloque TURSO_DATABASE_URL e TURSO_AUTH_TOKEN no Vercel.', 503); throw e; }
    if (secretMissing) throw new RuleError('Falta a chave do sistema: crie APP_SECRET nas variáveis do Vercel e publique de novo.', 503);
    await ensureSeed();
    if (DEMO) await prepareDemo();
  })().catch(e => { initPromise = null; throw e; });
  return initPromise;
}

export const app = express();
app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(express.json({ limit: '50kb' }));
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'same-origin', 'X-Frame-Options': 'SAMEORIGIN',
    'Permissions-Policy': 'camera=(self), microphone=(), geolocation=(), payment=()',
    'Content-Security-Policy': "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' blob: https://cdn.jsdelivr.net/npm/@mediapipe/ https://storage.googleapis.com/mediapipe-models/; frame-ancestors 'self'; base-uri 'self'; form-action 'self'; object-src 'none'",
  });
  if (req.path.startsWith('/api/')) res.set('Cache-Control', 'no-store');
  // Ações só valem se vierem do próprio site (CSRF).
  if (!['GET', 'HEAD'].includes(req.method) && req.headers.origin) {
    let ok = false;
    try { ok = new URL(req.headers.origin).host === (req.headers['x-forwarded-host'] || req.headers.host); } catch {}
    if (!ok) return res.status(403).json({ error: 'Origem não permitida.' });
  }
  next();
});

// ---------- utilidades ----------
const cookies = req => Object.fromEntries((req.headers.cookie || '').split(';').filter(c => c.includes('=')).map(c => {
  const i = c.indexOf('='); let v = c.slice(i + 1).trim(); try { v = decodeURIComponent(v); } catch { v = ''; } return [c.slice(0, i).trim(), v];
}));
const setCookie = (res, name, value, age) => res.append('Set-Cookie', `${name}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${age}${HTTPS ? '; Secure' : ''}`);
const clearCookie = (res, name) => setCookie(res, name, '', 0);
const baseUrl = req => `${req.headers['x-forwarded-proto'] || req.protocol}://${req.headers['x-forwarded-host'] || req.headers.host}`;
const wrap = fn => async (req, res) => {
  try { await init(); await fn(req, res); }
  catch (e) {
    if (e instanceof RuleError) return res.status(e.status).json({ error: e.message });
    console.error(e); res.status(500).json({ error: 'Erro inesperado. Tente de novo.' });
  }
};
const clean = (s, n = 120) => String(s || '').replace(/[<>]/g, '').trim().slice(0, n);
function normPhone(p) {
  let d = String(p || '').replace(/\D/g, '');
  if (d.length === 10 || d.length === 11) d = `55${d}`;
  if (!/^55\d{10,11}$/.test(d)) throw new RuleError('WhatsApp inválido. Use DDD + número.');
  return d;
}
function readName(v) { const n = clean(v, 80); if (n.length < 3 || !n.includes(' ')) throw new RuleError('Digite nome e sobrenome.'); return n; }
function readBirth(v) {
  if (!v) return '';
  const m = String(v).match(/^(\d{4})-(\d{2})-(\d{2})$/), d = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3]));
  if (!m || d.getUTCDate() !== +m[3] || +m[1] < 1900 || d > new Date()) throw new RuleError('Data de aniversário inválida.');
  return String(v);
}
async function limit(kind, value, max, windowSec, msg = 'Muitas tentativas. Espere alguns minutos e tente de novo.') {
  const win = Math.floor(Date.now() / 1000 / windowSec) * windowSec;
  const r = await db.get('INSERT INTO rate_limits (key, window_start, count) VALUES (?,?,1) ON CONFLICT(key, window_start) DO UPDATE SET count=count+1 RETURNING count', `${kind}:${keyHash(value)}`, win);
  if (Math.random() < 0.02) db.run('DELETE FROM rate_limits WHERE window_start<?', Math.floor(Date.now() / 1000) - 172800).catch(() => {});
  if (r.count > max) throw new RuleError(msg, 429);
}
const ip = req => String(req.headers['x-real-ip'] || req.ip || '');
const custById = id => db.get('SELECT * FROM customers WHERE id=?', id);
const audit = (staff, action, detail = '') => db.run('INSERT INTO events (type, staff_id, meta, created_at) VALUES (?,?,?,?)', 'audit', staff.id, JSON.stringify({ action, detail }), now()).catch(() => {});
const qrSvg = text => QRCode.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: 'M', color: { dark: '#14171A', light: '#FFFFFF' } });
const publicCustomer = c => ({ id: c.id, code: c.code, name: c.name, firstName: firstName(c.name), phone: c.phone, birthdate: c.birthdate, consentMarketing: !!c.consent_marketing });

const hhmm = iso => localParts(iso).time;
// Avisos por WhatsApp. Sem o WhatsApp ligado, ficam só registrados.
const say = (c, template, params, text) => send({ phone: c.phone, category: 'utility', template, params, customerId: c.id, text });
async function announce(customerId, games) {
  if (!games?.length) return;
  const c = await custById(customerId), titles = games.map(g => gameById(g).premio.titulo).join(' e ');
  await say(c, 'barbearia_premio', [firstName(c.name), titles], `${firstName(c.name)}, você liberou: ${titles}. Abra seu cartão para resgatar.`);
}

// ---------- sessão do cliente ----------
async function currentCustomer(req) {
  const t = readToken(cookies(req).bb_c);
  const c = t?.cid && await custById(t.cid);
  return c?.verified_at ? c : null;
}
const startSession = (res, c) => setCookie(res, 'bb_c', signToken({ cid: c.id }, 180 * 86400), 180 * 86400);
const needCustomer = fn => wrap(async (req, res) => {
  const c = await currentCustomer(req);
  if (!c) return res.status(401).json({ error: 'Entre com seu WhatsApp.' });
  req.customer = c; return fn(req, res);
});
async function sendOtp(c, req) {
  const row = await db.get('SELECT last_sent_at FROM otps WHERE phone=?', c.phone);
  if (row && Date.now() - new Date(row.last_sent_at) < 45000) throw new RuleError('Aguarde alguns segundos para pedir outro código.', 429);
  await limit('otp-phone', c.phone, 5, 3600, 'Muitos códigos para esse número. Tente de novo em 1 hora.');
  await limit('otp-ip', ip(req), 30, 3600);
  const code = randomDigits(6);
  await db.run(`INSERT INTO otps (phone, code_hash, expires_at, attempts, last_sent_at) VALUES (?,?,?,0,?)
    ON CONFLICT(phone) DO UPDATE SET code_hash=excluded.code_hash, expires_at=excluded.expires_at, attempts=0, last_sent_at=excluded.last_sent_at`,
  c.phone, hashCode(code), new Date(Date.now() + RULES.otpTtlMinutes * MIN).toISOString(), new Date().toISOString());
  await send({ phone: c.phone, category: 'authentication', template: process.env.WA_TEMPLATE_OTP || 'barbearia_codigo', params: [code], customerId: c.id, text: `Seu código: ${code}. Não compartilhe.` });
  return SHOW_CODE ? { devCode: code } : {};
}

const api = express.Router();
api.get('/config', wrap(async (req, res) => {
  const s = await getSettings();
  res.json({ brand: s.brand, services: servicesWith(s), games: gamesOn(s), levels: LEVELS, trail: TRAIL, looks: LOOKS, rules: RULES, passe: s.passe, quietText: quietText(s.quiet), professional: ramo.profissional,
    barbers: await db.all('SELECT id, name FROM staff WHERE active=1 AND chair=1 ORDER BY id'), demo: DEMO, whatsapp: !isConsoleDriver() });
}));

api.post('/signup', wrap(async (req, res) => {
  const b = req.body || {};
  await limit('signup', ip(req), 15, 3600);
  const name = readName(b.name), phone = normPhone(b.phone), birth = readBirth(b.birthdate);
  if (!b.acceptTerms) throw new RuleError('Para participar, aceite o regulamento e a política de privacidade.');
  let c = await db.get('SELECT * FROM customers WHERE phone=?', phone);
  if (c?.verified_at) throw new RuleError('Esse WhatsApp já tem cartão. É só entrar com ele.', 409);
  const friend = b.ref ? await db.get('SELECT id FROM customers WHERE code=? AND verified_at IS NOT NULL', clean(b.ref, 12).toUpperCase()) : null;
  if (c) await db.run('UPDATE customers SET name=?, birthdate=?, consent_marketing=?, referred_by=COALESCE(?, referred_by) WHERE id=?', name, birth, !!b.consentMarketing, friend?.id, c.id);
  else {
    let code; do { code = `CF-${randomCode(4)}`; } while (await db.get('SELECT 1 x FROM customers WHERE code=?', code));
    await db.run('INSERT INTO customers (code, name, phone, birthdate, consent_marketing, referred_by, secret, created_at) VALUES (?,?,?,?,?,?,?,?)', code, name, phone, birth, !!b.consentMarketing, friend?.id, randomSecret(), now());
  }
  c = await db.get('SELECT * FROM customers WHERE phone=?', phone);
  setCookie(res, 'bb_p', signToken({ cid: c.id }, 3600), 3600);
  res.json({ ok: true, phone, ...(await sendOtp(c, req)) });
}));
api.post('/login', wrap(async (req, res) => {
  const phone = normPhone(req.body?.phone);
  await limit('login', ip(req), 20, 900);
  const c = await db.get('SELECT * FROM customers WHERE phone=?', phone);
  if (!c) throw new RuleError('Não achamos cartão com esse WhatsApp. Faça seu cadastro.', 404);
  setCookie(res, 'bb_p', signToken({ cid: c.id }, 3600), 3600);
  res.json({ ok: true, phone, ...(await sendOtp(c, req)) });
}));
const pendingCustomer = async req => { const p = readToken(cookies(req).bb_p); const c = p?.cid && await custById(p.cid); if (!c) throw new RuleError('Comece o cadastro de novo.', 401); return c; };
api.post('/resend', wrap(async (req, res) => res.json({ ok: true, ...(await sendOtp(await pendingCustomer(req), req)) })));
api.post('/verify', wrap(async (req, res) => {
  const c = await pendingCustomer(req);
  await limit('verify', ip(req), 30, 900);
  const row = await db.get('SELECT * FROM otps WHERE phone=?', c.phone);
  if (!row || row.expires_at < new Date().toISOString()) throw new RuleError('Código vencido. Peça outro.');
  if (row.attempts >= RULES.otpMaxAttempts) throw new RuleError('Muitas tentativas. Peça outro código.', 429);
  if (hashCode(String(req.body?.code || '').replace(/\D/g, '')) !== row.code_hash) {
    await db.run('UPDATE otps SET attempts=attempts+1 WHERE phone=?', c.phone);
    throw new RuleError('Código incorreto.');
  }
  await db.run('DELETE FROM otps WHERE phone=?', c.phone);
  const first = !c.verified_at;
  if (first) await db.run('UPDATE customers SET verified_at=? WHERE id=?', now(), c.id);
  const gift = first ? await welcomeReferred(await custById(c.id)) : false;
  startSession(res, c); clearCookie(res, 'bb_p');
  res.json({ ok: true, first, gift });
}));

api.get('/me', wrap(async (req, res) => {
  const c = await currentCustomer(req);
  res.json(c ? { customer: publicCustomer(c), summary: await summary(c) } : { customer: null });
}));
api.patch('/me', needCustomer(async (req, res) => {
  const b = req.body || {}, c = req.customer;
  await db.run('UPDATE customers SET name=?, birthdate=?, consent_marketing=? WHERE id=?', b.name !== undefined ? readName(b.name) : c.name,
    b.birthdate !== undefined ? readBirth(b.birthdate) : c.birthdate, b.consentMarketing !== undefined ? !!b.consentMarketing : c.consent_marketing, c.id);
  res.json({ customer: publicCustomer(await custById(c.id)) });
}));
// LGPD: apaga os dados pessoais e deixa o histórico anônimo.
api.delete('/me', needCustomer(async (req, res) => {
  const id = req.customer.id;
  await db.run("UPDATE customers SET name='Cliente removido', phone=?, birthdate='', consent_marketing=0, verified_at=NULL WHERE id=?", `removido-${id}`, id);
  await db.run("UPDATE appointments SET status='cancelado' WHERE customer_id=? AND status='marcado'", id);
  await db.run('DELETE FROM rewards WHERE customer_id=? AND used_at IS NULL', id);
  clearCookie(res, 'bb_c'); res.json({ ok: true });
}));
api.post('/logout', (req, res) => { clearCookie(res, 'bb_c'); clearCookie(res, 'bb_p'); res.json({ ok: true }); });

api.get('/qr', needCustomer(async (req, res) => { const q = qrFor(req.customer); res.json({ svg: await qrSvg(q.payload), short: q.short, expiresIn: q.expiresIn }); }));
api.get('/pulse', needCustomer(async (req, res) => res.json({ pulse: await pulse(req.customer.id) })));
api.get('/history', needCustomer(async (req, res) => res.json(await history(req.customer.id))));
api.post('/rewards/:id/claim', needCustomer(async (req, res) => { const r = await claim(req.customer.id, Number(req.params.id)); res.json({ game: r.game_id, expiresAt: r.expires_at }); }));

// ---------- agenda do cliente ----------
api.get('/agenda/days', needCustomer(async (req, res) => res.json(await days(req.customer))));
api.get('/agenda/slots', needCustomer(async (req, res) => res.json(await slots({ customer: req.customer, staffId: Number(req.query.barber), day: String(req.query.day), services: String(req.query.services || 'corte').split(',') }))));
api.post('/agenda', needCustomer(async (req, res) => {
  const b = req.body || {}, c = req.customer;
  const r = await book({ customer: c, staffId: Number(b.barber), day: String(b.day || ''), time: String(b.time || ''), services: b.services, usePass: !!b.usePass, look: b.look });
  if (r.moved) {
    const m = await custById(r.moved.customer_id);
    await say(m, 'barbearia_mudou', [firstName(m.name), hhmm(r.moved.starts_at), hhmm(r.moved.to)],
      `${firstName(m.name)}, seu horário das ${hhmm(r.moved.starts_at)} passou para ${hhmm(r.moved.to)}, no mesmo dia e com o mesmo ${ramo.profissional}. Você ganhou 1 carimbo por isso. Se não puder, abra o cartão e escolha outro.`);
    await announce(m.id, r.moved.bonus.fresh);
  }
  res.json({ id: r.id, startsAt: r.startsAt, barber: r.barber, passUsed: r.passUsed, rebooked: r.rebooked });
}));
api.post('/agenda/:id/cancel', needCustomer(async (req, res) => { await cancelByCustomer(req.customer, Number(req.params.id)); res.json({ ok: true }); }));
api.post('/agenda/:id/seen', needCustomer(async (req, res) => { await sawMove(req.customer, Number(req.params.id)); res.json({ ok: true }); }));

// ---------- equipe ----------
async function currentStaff(req) {
  const t = readToken(cookies(req).bb_s);
  const s = t?.sid && await db.get('SELECT * FROM staff WHERE id=? AND active=1', t.sid);
  return s && t.pv === passVersion(s.pass_hash) ? s : null;
}
const needStaff = (role, fn) => wrap(async (req, res) => {
  const s = await currentStaff(req);
  if (!s) return res.status(401).json({ error: 'Entre com seu usuário.' });
  if (role && s.role !== role) return res.status(403).json({ error: 'Só o dono tem acesso.' });
  req.staff = s; return fn(req, res);
});
const staffPublic = s => ({ id: s.id, name: s.name, role: s.role, chair: !!s.chair });
const staffSession = (res, s) => setCookie(res, 'bb_s', signToken({ sid: s.id, pv: passVersion(s.pass_hash) }, 14 * 3600), 14 * 3600);
api.post('/staff/login', wrap(async (req, res) => {
  const login = clean(req.body?.login, 40).toLowerCase();
  await limit('staff-ip', ip(req), 20, 900); await limit('staff-login', login, 10, 900, 'Muitas tentativas para esse usuário. Espere 15 minutos.');
  const s = await db.get('SELECT * FROM staff WHERE login=? AND active=1', login);
  if (!s || !checkPassword(String(req.body?.password || ''), s.pass_hash)) throw new RuleError('Usuário ou senha incorretos.', 401);
  staffSession(res, s); res.json({ staff: staffPublic(s) });
}));
api.post('/staff/logout', (req, res) => { clearCookie(res, 'bb_s'); res.json({ ok: true }); });
api.get('/staff/me', wrap(async (req, res) => { const s = await currentStaff(req); res.json({ staff: s ? staffPublic(s) : null }); }));
api.post('/staff/password', needStaff(null, async (req, res) => {
  const { current, password } = req.body || {};
  await limit('staff-pw', String(req.staff.id), 10, 900);
  if (!checkPassword(String(current || ''), req.staff.pass_hash)) throw new RuleError('Senha atual incorreta.');
  if (String(password || '').length < 8) throw new RuleError('A senha nova precisa de pelo menos 8 caracteres.');
  const hash = hashPassword(String(password));
  await db.run('UPDATE staff SET pass_hash=? WHERE id=?', hash, req.staff.id);
  staffSession(res, { ...req.staff, pass_hash: hash }); res.json({ ok: true });
}));

api.get('/barbeiro/day', needStaff(null, async (req, res) => {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(req.query.day) ? req.query.day : localParts().day;
  const recent = await db.all(`SELECT v.id, v.services, v.paid, v.created_at, v.staff_id, c.name customer, (SELECT COUNT(*) FROM stamps x WHERE x.visit_id=v.id AND x.reversed_at IS NULL) stamps
    FROM visits v JOIN customers c ON c.id=v.customer_id WHERE v.local_day=? AND v.reversed_at IS NULL ${req.staff.role === 'dono' ? '' : 'AND v.staff_id=?'} ORDER BY v.created_at DESC LIMIT 40`, ...[day, ...(req.staff.role === 'dono' ? [] : [req.staff.id])]);
  res.json({ day, today: localParts().day, now: now(), ...(await dayBoard(day, req.staff)),
    recent: recent.map(v => ({ ...v, services: JSON.parse(v.services), canUndo: clock() - new Date(v.created_at) < RULES.undoMinutes * MIN })) });
}));
api.post('/barbeiro/status', needStaff(null, async (req, res) => {
  const { id, status } = req.body || {};
  await setStatus(Number(id), String(status), req.staff);
  if (status === 'cancelado') {
    const a = await db.get('SELECT a.starts_at, c.* FROM appointments a JOIN customers c ON c.id=a.customer_id WHERE a.id=?', Number(id));
    await say(a, 'barbearia_desmarcado', [firstName(a.name), hhmm(a.starts_at)], `${firstName(a.name)}, tivemos que desmarcar seu horário das ${hhmm(a.starts_at)}. Escolha outro no seu cartão.`);
  }
  audit(req.staff, `status_${status}`, id); res.json({ ok: true });
}));
// Quem é o cliente e o que ele tem para usar. Vem do horário marcado ou do QR lido.
async function counterView(c, appointment, staff) {
  const settings = await getSettings(), st = fold(await loadHistory(c.id), settings);
  const next = GAMES.filter(g => g.casa > st.pos && !settings.off.includes(g.id)).sort((a, b) => a.casa - b.casa)[0];
  return {
    token: signToken({ cid: c.id, sid: staff.id, aid: appointment?.id || null }, 900),
    customer: { name: c.name, firstName: firstName(c.name) }, visits: st.visits, level: LEVELS.filter(l => st.visits >= l.min).at(-1).label,
    trail: { pos: st.pos, size: TRAIL }, next: next ? { left: next.casa - st.pos, title: next.premio.titulo } : null,
    appointment: appointment ? { id: appointment.id, startsAt: appointment.starts_at, services: JSON.parse(appointment.services), status: appointment.status, look: LOOKS.find(l => l.id === appointment.look)?.nome || '' } : null,
    rewards: (await usableRewards(c.id)).map(r => ({ id: r.id, ...gameById(r.game_id).premio, expiresAt: r.expires_at })),
  };
}
api.get('/barbeiro/open/:id', needStaff(null, async (req, res) => {
  const a = await db.get('SELECT * FROM appointments WHERE id=?', Number(req.params.id));
  if (!a || (req.staff.role !== 'dono' && a.staff_id !== req.staff.id)) throw new RuleError('Horário não encontrado.', 404);
  res.json(await counterView(await custById(a.customer_id), a, req.staff));
}));
api.post('/barbeiro/lookup', needStaff(null, async (req, res) => {
  await limit('lookup', String(req.staff.id), 120, 600);
  const text = String(req.body?.scan || '').trim().toUpperCase(), m = text.match(/(?:CF1:)?(CF-[A-Z0-9]{4})|^(?:CF-?)?([A-Z0-9]{4})-?\d{3}$/);
  const found = m ? await db.get('SELECT * FROM customers WHERE code=? AND verified_at IS NOT NULL', m[1] || `CF-${m[2]}`) : null;
  const c = found ? parseScan(req.body.scan, k => (k === found.code ? found : null)) : null;
  if (!c) throw new RuleError('QR inválido ou vencido. Peça para o cliente atualizar a tela.', 404);
  // Tem horário hoje? Abre por ele, para valer pontualidade e "já deixa marcado".
  const a = await db.get("SELECT * FROM appointments WHERE customer_id=? AND local_day=? AND status IN ('marcado','chegou') ORDER BY starts_at LIMIT 1", c.id, localParts().day);
  res.json(await counterView(c, a && (req.staff.role === 'dono' || a.staff_id === req.staff.id) ? a : null, req.staff));
}));
const counterToken = req => { const t = readToken(req.body?.token); if (!t || t.sid !== req.staff.id) throw new RuleError('Abra o cliente de novo.', 401); return t; };
api.post('/barbeiro/price', needStaff(null, async (req, res) => {
  const t = counterToken(req), services = servicesWith(await getSettings()), ids = (req.body.services || []).filter(i => serviceById(i));
  const reward = req.body.rewardId ? (await usableRewards(t.cid)).find(r => r.id === Number(req.body.rewardId)) : null;
  res.json(price(ids, reward, services));
}));
api.post('/barbeiro/conclude', needStaff(null, async (req, res) => {
  const t = counterToken(req);
  const r = await conclude({ customerId: t.cid, appointmentId: t.aid, staff: req.staff, services: req.body.services, rewardId: req.body.rewardId });
  await announce(r.customer.id, r.fresh);
  if (r.referrer) await announce(r.referrer, ['parceiro']);
  res.json({ visitId: r.visitId, firstName: firstName(r.customer.name), paid: r.bill.paid, off: r.bill.off, stamp: r.stamp, birthday: r.birthday, reason: r.reason, pos: r.pos, size: TRAIL, won: r.fresh.map(g => gameById(g).premio.titulo) });
}));
api.post('/barbeiro/undo', needStaff(null, async (req, res) => { await undoVisit(Number(req.body?.visitId), req.staff); audit(req.staff, 'desfez', req.body?.visitId); res.json({ ok: true }); }));
api.get('/barbeiro/cadastro-qr', needStaff(null, async (req, res) => res.json({ svg: await qrSvg(baseUrl(req)) })));

// ---------- painel do dono ----------
api.get('/painel/overview', needStaff('dono', async (req, res) => res.json(await overview([7, 30, 90].includes(+req.query.days) ? +req.query.days : 30))));
api.get('/painel/clientes', needStaff('dono', async (req, res) => res.json(await customersState())));
api.get('/painel/jogo', needStaff('dono', async (req, res) => res.json(await gamesReport())));
api.post('/painel/jogo/:id', needStaff('dono', async (req, res) => {
  const g = gameById(req.params.id), s = await getSettings();
  if (!g) throw new RuleError('Gamificação não encontrada.', 404);
  const on = !!req.body?.on;
  // Religou: conta só daqui para a frente, para não soltar um monte de prêmio de uma vez.
  await saveSettings({ off: on ? s.off.filter(x => x !== g.id) : [...new Set([...s.off, g.id])], since: on && s.off.includes(g.id) ? { ...s.since, [g.id]: now() } : s.since });
  audit(req.staff, on ? 'ligou' : 'desligou', g.id); res.json({ ok: true });
}));
api.get('/painel/ajustes', needStaff('dono', async (req, res) => { const s = await getSettings(); res.json({ ...s, services: servicesWith(s) }); }));
api.put('/painel/ajustes', needStaff('dono', async (req, res) => {
  const b = req.body || {}, s = await getSettings(), patch = {}, time = v => /^([01]\d|2[0-3]):[0-5]\d$/.test(v), int = (v, a, z) => Math.min(z, Math.max(a, Math.round(Number(v) || 0)));
  if (b.brand) {
    const name = clean(b.brand.name, 40);
    if (!name) throw new RuleError('Digite o nome da barbearia.');
    patch.brand = { name, color: /^#[0-9a-f]{6}$/i.test(b.brand.color) ? b.brand.color : s.brand.color };
  }
  if (b.hours) patch.hours = Object.fromEntries(WEEK.map(d => {
    const h = b.hours[d]; if (!h) return [d, null];
    if (!time(h[0]) || !time(h[1]) || h[0] >= h[1]) throw new RuleError('Confira o horário de funcionamento.');
    return [d, [h[0], h[1]]];
  }));
  if (b.quiet) patch.quiet = { days: WEEK.filter(d => b.quiet.days?.includes(d)), until: time(b.quiet.until) ? b.quiet.until : s.quiet.until };
  if (b.passe) patch.passe = { avisoHoras: int(b.passe.avisoHoras, 1, 72), maxMinutos: int(b.passe.maxMinutos, 30, 480), protegeDias: int(b.passe.protegeDias, 0, 365), porDia: int(b.passe.porDia, 1, 5) };
  if (b.prices) patch.prices = Object.fromEntries(Object.entries(b.prices).filter(([k, v]) => serviceById(k) && Number(v) > 0 && Number(v) < 10000).map(([k, v]) => [k, Number(v)]));
  await saveSettings(patch); audit(req.staff, 'ajustes', Object.keys(patch).join(',')); res.json({ ok: true });
}));
api.get('/painel/equipe', needStaff('dono', async (req, res) => res.json(await db.all('SELECT id, name, login, role, chair, active FROM staff ORDER BY role DESC, id'))));
api.post('/painel/equipe', needStaff('dono', async (req, res) => {
  const name = clean(req.body?.name, 40), login = clean(req.body?.login, 30).toLowerCase().replace(/[^a-z0-9._-]/g, ''), password = String(req.body?.password || '');
  if (!name || login.length < 3) throw new RuleError('Preencha nome e usuário (3 letras ou mais).');
  if (password.length < 8) throw new RuleError('A senha precisa de pelo menos 8 caracteres.');
  if (await db.get('SELECT 1 x FROM staff WHERE login=?', login)) throw new RuleError('Esse usuário já existe.', 409);
  await db.run("INSERT INTO staff (name, login, pass_hash, role, chair, created_at) VALUES (?,?,?,'barbeiro',1,?)", name, login, hashPassword(password), now());
  audit(req.staff, 'criou_barbeiro', login); res.json({ ok: true });
}));
api.post('/painel/equipe/:id', needStaff('dono', async (req, res) => {
  const s = await db.get("SELECT * FROM staff WHERE id=? AND role='barbeiro'", Number(req.params.id));
  if (!s) throw new RuleError('Barbeiro não encontrado.', 404);
  if (req.body?.password !== undefined) {
    if (String(req.body.password).length < 8) throw new RuleError('A senha precisa de pelo menos 8 caracteres.');
    await db.run('UPDATE staff SET pass_hash=? WHERE id=?', hashPassword(String(req.body.password)), s.id);
  }
  if (req.body?.active !== undefined) await db.run('UPDATE staff SET active=? WHERE id=?', !!req.body.active, s.id);
  audit(req.staff, 'editou_barbeiro', s.login); res.json({ ok: true });
}));

// ---------- demonstração: entrar com um toque ----------
// Só existe com DEMO=1. Desligue antes de usar com cliente de verdade.
if (DEMO) {
  api.get('/demo', wrap(async (req, res) => res.json(await demoPeople())));
  api.post('/demo/entrar', wrap(async (req, res) => {
    const id = req.body?.cliente;
    if (id) {
      const c = await db.get('SELECT * FROM customers WHERE id=? AND demo=1 AND verified_at IS NOT NULL', Number(id));
      if (!c) throw new RuleError('Cliente de demonstração não encontrado.', 404);
      startSession(res, c); return res.json({ ok: true });
    }
    staffSession(res, await db.get("SELECT * FROM staff WHERE role='dono' ORDER BY id LIMIT 1")); res.json({ ok: true });
  }));
  // Volta tudo ao começo, para mostrar de novo do zero.
  api.post('/demo/zerar', wrap(async (req, res) => { await limit('zerar', ip(req), 6, 3600); await wipeDemo(); await prepareDemo(); clearCookie(res, 'bb_c'); res.json({ ok: true }); }));
}
api.use((req, res) => res.status(404).json({ error: 'Não encontrado.' }));
app.use('/api', api);

const PUBLIC = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'public');
app.use(express.static(PUBLIC, { extensions: ['html'], setHeaders: (res, file) => res.set('Cache-Control', /[\\/]visao[\\/]/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache') }));
app.use((req, res) => res.redirect('/'));
export { HOUR };
