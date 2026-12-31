// Envio de mensagens. Três "motoristas":
//  - console: desenvolvimento. Não envia nada, só mostra no terminal.
//  - meta:    WhatsApp Cloud API oficial (precisa de conta e templates aprovados).
//  - sms:     gancho para um provedor de SMS (plano B para quem não tem WhatsApp).
// Toda mensagem fica registrada na tabela messages, com o custo estimado,
// para o relatório de consumo por loja.
import { db, now } from './db.js';

export const PRICE_BRL = { authentication: 0.035, utility: 0.035, marketing: 0.3217, sms: 0.07 };
const DRIVER = process.env.MSG_DRIVER || 'console';

function log(phone, category, template, status, customerId, campaign) {
  return db.run('INSERT INTO messages (customer_id, phone, category, template, status, cost_brl, campaign, created_at) VALUES (?,?,?,?,?,?,?,?)',
    customerId ?? null, phone, category, template, status, status === 'enviado' ? PRICE_BRL[category] ?? 0 : 0, campaign || '', now());
}

async function sendMeta(phone, template, params) {
  const token = process.env.WA_TOKEN, phoneId = process.env.WA_PHONE_ID;
  if (!token || !phoneId) throw new Error('WA_TOKEN e WA_PHONE_ID não configurados');
  const body = {
    messaging_product: 'whatsapp', to: phone, type: 'template',
    template: {
      name: template, language: { code: 'pt_BR' },
      components: params.length ? [{ type: 'body', parameters: params.map(t => ({ type: 'text', text: String(t) })) }] : [],
    },
  };
  // Template de autenticação também exige o código no botão "copiar código".
  if (template === (process.env.WA_TEMPLATE_OTP || 'barbearia_codigo')) {
    body.template.components.push({ type: 'button', sub_type: 'url', index: '0', parameters: [{ type: 'text', text: String(params[0]) }] });
  }
  const r = await fetch(`https://graph.facebook.com/v21.0/${phoneId}/messages`, {
    method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  if (!r.ok) throw new Error(`WhatsApp ${r.status}: ${await r.text()}`);
}

export async function send({ phone, category, template, params = [], customerId, text, campaign }) {
  try {
    if (DRIVER === 'meta') await sendMeta(phone, template, params);
    else if (!process.env.QUIET) console.log(`[mensagem ${category}] para +${phone}: ${text || template + ' ' + params.join(', ')}`);
    await log(phone, category, template, DRIVER === 'console' ? 'simulado' : 'enviado', customerId, campaign);
    return true;
  } catch (e) {
    console.error('[mensagem] falhou:', e.message);
    await log(phone, category, template, 'falhou', customerId, campaign).catch(() => {});
    return false;
  }
}

export const isConsoleDriver = () => DRIVER === 'console';
