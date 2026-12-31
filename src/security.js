import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { VERCEL, SHOWCASE, TURSO_TOKEN } from './ambiente.js';

// Chave do servidor: use APP_SECRET em produção. Em desenvolvimento,
// uma chave aleatória é criada e guardada em data/.secret.
export let secretMissing = false;
function loadSecret() {
  if (process.env.APP_SECRET) return process.env.APP_SECRET;
  // No Vercel, sem APP_SECRET, deriva a chave do token do Turso (que já é secreto).
  if (TURSO_TOKEN) return crypto.createHash('sha256').update(`fidelidade:${TURSO_TOKEN}`).digest('hex');
  // Vitrine: só há dados de mentira e qualquer um entra com um toque. A chave fixa evita cair da conta à toa.
  if (SHOWCASE) return crypto.createHash('sha256').update(`vitrine:${process.env.VERCEL_PROJECT_ID || process.env.VERCEL_URL || ''}`).digest('hex');
  if (VERCEL) { secretMissing = true; return crypto.randomBytes(32).toString('hex'); } // o app avisa na tela e não abre
  const f = path.resolve('data/.secret');
  if (fs.existsSync(f)) return fs.readFileSync(f, 'utf8').trim();
  const s = crypto.randomBytes(32).toString('hex');
  fs.mkdirSync(path.dirname(f), { recursive: true });
  fs.writeFileSync(f, s, { mode: 0o600 });
  return s;
}
const SECRET = loadSecret();

const hmac = (key, data) => crypto.createHmac('sha256', key).update(String(data)).digest();
const b64u = buf => Buffer.from(buf).toString('base64url');

export function hashPassword(pw, salt = crypto.randomBytes(16)) {
  const hash = crypto.scryptSync(pw, salt, 32);
  return `${b64u(salt)}.${b64u(hash)}`;
}
export function checkPassword(pw, stored) {
  const [s, h] = String(stored).split('.');
  if (!s || !h) return false;
  const calc = crypto.scryptSync(pw, Buffer.from(s, 'base64url'), 32);
  const want = Buffer.from(h, 'base64url');
  return want.length === calc.length && crypto.timingSafeEqual(calc, want);
}

// Token de sessão assinado (cookie). Formato: payload.assinatura
export function signToken(payload, ttlSeconds) {
  const body = b64u(JSON.stringify({ ...payload, exp: Math.floor(Date.now() / 1000) + ttlSeconds }));
  return `${body}.${b64u(hmac(SECRET, body))}`;
}
export function readToken(token) {
  if (!token || !token.includes('.')) return null;
  const [body, sig] = token.split('.');
  const want = b64u(hmac(SECRET, body));
  if (sig.length !== want.length || !crypto.timingSafeEqual(Buffer.from(sig), Buffer.from(want))) return null;
  try {
    const p = JSON.parse(Buffer.from(body, 'base64url').toString());
    return p.exp > Date.now() / 1000 ? p : null;
  } catch { return null; }
}

export const hashCode = code => b64u(hmac(SECRET, `otp:${code}`));
// Marca da senha atual dentro do cookie da equipe: trocar a senha derruba as sessões antigas.
// Senha da vitrine: ninguém precisa dela, mas tem de ser sempre a mesma para a sessão durar.
export const showcasePass = login => ({ pw: b64u(hmac(SECRET, `senha:${login}`)), salt: hmac(SECRET, `sal:${login}`).subarray(0, 16) });
export const passVersion = passHash => b64u(hmac(SECRET, `pv:${passHash}`)).slice(0, 10);
// Chave curta e não reversível para guardar IP/telefone nos limites de tentativa.
export const keyHash = v => b64u(hmac(SECRET, `rl:${v}`)).slice(0, 16);
// Confere a assinatura do webhook da Meta (X-Hub-Signature-256).
export function checkMetaSignature(raw, header, appSecret) {
  if (!raw || !header || !appSecret) return false;
  const want = 'sha256=' + crypto.createHmac('sha256', appSecret).update(raw).digest('hex');
  return header.length === want.length && crypto.timingSafeEqual(Buffer.from(header), Buffer.from(want));
}
export const randomDigits = n => Array.from({ length: n }, () => crypto.randomInt(10)).join('');
export const randomSecret = () => crypto.randomBytes(20).toString('hex');

const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // sem 0/O, 1/I
export function randomCode(len) {
  return Array.from(crypto.randomBytes(len), b => ALPHA[b % ALPHA.length]).join('');
}

// QR dinâmico: muda a cada 60 s, aceita o passo atual e o anterior.
// Também gera um código curto para digitar quando a câmera não lê.
const STEP = 60;
const stepNow = () => Math.floor(Date.now() / 1000 / STEP);
const qrSig = (secret, step) => b64u(hmac(secret, `qr:${step}`)).slice(0, 12);
const qrPin = (secret, step) => String(hmac(secret, `pin:${step}`).readUInt32BE(0) % 1000).padStart(3, '0');

export function qrFor(customer) {
  const step = stepNow();
  return {
    payload: `CF1:${customer.code}:${step}:${qrSig(customer.secret, step)}`,
    short: `${customer.code.replace('CF-', '')}-${qrPin(customer.secret, step)}`,
    expiresIn: STEP - (Math.floor(Date.now() / 1000) % STEP),
  };
}

// Devolve o código do cliente (CF-XXXX) se o QR ou o código curto for válido.
export function parseScan(text, findByCode) {
  const t = String(text || '').trim().toUpperCase();
  const steps = [stepNow(), stepNow() - 1];
  let m = t.match(/^CF1:(CF-[A-Z0-9]{4}):(\d+):([A-Z0-9_-]{12})$/i);
  if (m) {
    const c = findByCode(m[1].toUpperCase());
    const step = Number(m[2]);
    const sig = String(text).trim().split(':')[3];
    if (c && steps.includes(step) && sig === qrSig(c.secret, step)) return c;
    return null;
  }
  m = t.replace(/\s/g, '').match(/^(?:CF-?)?([A-Z0-9]{4})-?(\d{3})$/);
  if (m) {
    const c = findByCode(`CF-${m[1]}`);
    if (c && steps.some(s => qrPin(c.secret, s) === m[2])) return c;
  }
  return null;
}

// Compara segredos sem revelar, pelo tempo de resposta, quantas letras estão certas.
export const sameSecret = (a, b) => crypto.timingSafeEqual(hmac(SECRET, String(a || '')), hmac(SECRET, String(b || '')));
