import test from 'node:test';
import assert from 'node:assert/strict';
process.env.DEMO = '1';
const { db } = await import('./apoio.js');
const { app, init } = await import('../src/app.js');
await init();
const srv = app.listen(0), base = `http://127.0.0.1:${srv.address().port}/api`;
test.after(() => srv.close());
function browser() {
  const jar = {};
  return async (path, method = 'GET', body, headers = {}) => {
    const r = await fetch(base + path, { method, headers: { cookie: Object.entries(jar).map(([k, v]) => `${k}=${v}`).join('; '), ...(body ? { 'content-type': 'application/json' } : {}), ...headers }, body: body && JSON.stringify(body) });
    for (const c of r.headers.getSetCookie()) { const [k, v] = c.split(';')[0].split('='); jar[k] = v; }
    return { status: r.status, data: await r.json() };
  };
}
const demo = (await browser()('/demo')).data.people;

test('cadastro com indicação: código, presente e cartão', async () => {
  const b = browser(), ref = (await db.get('SELECT code FROM customers WHERE id=?', demo[0].id)).code;
  const s = await b('/signup', 'POST', { name: 'Novo Cliente', phone: '(21) 98888-7777', acceptTerms: true, ref });
  assert.match(s.data.devCode, /^\d{6}$/);
  assert.equal((await b('/verify', 'POST', { code: '000000' })).status, 400);
  assert.equal((await b('/verify', 'POST', { code: s.data.devCode })).data.gift, true);
  const me = (await b('/me')).data; assert.equal(me.customer.firstName, 'Novo'); assert.equal(me.summary.rewards[0].game, 'parceiro');
  assert.equal((await browser()('/signup', 'POST', { name: 'Novo Cliente', phone: '21988887777', acceptTerms: true })).status, 409);
});

test('portas fechadas: sem login, barbeiro no painel, outro site', async () => {
  const b = browser();
  for (const p of ['/qr', '/history', '/agenda/days', '/barbeiro/day', '/painel/overview', '/painel/clientes', '/painel/ajustes']) assert.equal((await b(p)).status, 401, p);
  assert.equal((await b('/login', 'POST', { phone: '21988887777' }, { origin: 'https://outro.site' })).status, 403);
  // Cliente não vira equipe, e equipe não vira cliente.
  await b('/demo/entrar', 'POST', { cliente: demo[0].id }); assert.equal((await b('/painel/overview')).status, 401);
});

test('do QR ao carimbo, com prêmio e desfazer', async () => {
  const c = browser(), s = browser();
  await c('/demo/entrar', 'POST', { cliente: demo[0].id }); await s('/demo/entrar', 'POST', {});
  const before = (await c('/me')).data.summary, short = (await c('/qr')).data.short;
  const v = (await s('/barbeiro/lookup', 'POST', { scan: short })).data;
  assert.equal(v.trail.pos, 14); assert.equal(v.next.left, 1);
  const r = (await s('/barbeiro/conclude', 'POST', { token: v.token, services: ['corte'] })).data;
  assert.ok(r.won.includes('Passe livre na agenda'));
  const after = (await c('/me')).data.summary; assert.equal(after.trail.pos, 15); assert.notEqual(after.pulse, before.pulse);
  const p = after.rewards.find(x => x.game === 't15'); assert.equal((await c(`/rewards/${p.id}/claim`, 'POST')).status, 200);
  assert.equal((await s('/barbeiro/undo', 'POST', { visitId: r.visitId })).status, 200);
  assert.equal((await c('/me')).data.summary.trail.pos, 14);
  assert.equal((await s('/barbeiro/lookup', 'POST', { scan: 'ABCD-123' })).status, 404);
  assert.equal((await s('/barbeiro/conclude', 'POST', { token: 'falso.token', services: ['corte'] })).status, 401);
});

test('painel responde e liga/desliga gamificação', async () => {
  const s = browser(); await s('/demo/entrar', 'POST', {});
  const o = (await s('/painel/overview?days=30')).data; assert.ok(o.kpis.visits > 20 && o.kpis.returnRate > 0 && o.trail.length === 7);
  assert.ok((await s('/painel/clientes')).data.length > 60);
  await s('/painel/jogo/t3', 'POST', { on: false }); assert.equal((await s('/config')).data.games.length, 14);
  await s('/painel/jogo/t3', 'POST', { on: true }); assert.equal((await s('/painel/jogo')).data.games.filter(g => g.on).length, 15);
  assert.equal((await s('/painel/ajustes', 'PUT', { brand: { name: '' } })).status, 400);
  await s('/painel/ajustes', 'PUT', { brand: { name: 'Navalha <b>', color: 'red' }, passe: { avisoHoras: 999 } });
  const a = (await s('/painel/ajustes')).data; assert.equal(a.brand.name, 'Navalha b'); assert.equal(a.brand.color, '#12805C'); assert.equal(a.passe.avisoHoras, 72);
});
