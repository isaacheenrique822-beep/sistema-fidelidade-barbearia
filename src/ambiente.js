// Onde o sistema está rodando e com qual banco.
// - No computador: arquivo local em data/.
// - No Vercel com Turso: banco de verdade.
// - No Vercel sem banco nenhum: vitrine. Abre a demonstração com dados de mentira numa pasta temporária,
//   que o Vercel apaga sozinho de tempos em tempos. Serve para navegar, nunca para cliente de verdade.
const envFind = re => Object.entries(process.env).find(([k, v]) => re.test(k) && v)?.[1];
export const VERCEL = !!process.env.VERCEL;
// A integração do Turso no Vercel às vezes cria as variáveis com outro nome.
export const TURSO_URL = process.env.TURSO_DATABASE_URL || envFind(/TURSO.*_URL$/);
export const TURSO_TOKEN = process.env.TURSO_AUTH_TOKEN || envFind(/TURSO.*TOKEN$/);
// Quem já definiu a senha do dono quer usar de verdade: aí falta de banco é erro, não vitrine.
export const SHOWCASE = VERCEL && !TURSO_URL && process.env.DEMO !== '0' && !process.env.ADMIN_PASSWORD;
export const DEMO = process.env.DEMO === '1' || SHOWCASE;
