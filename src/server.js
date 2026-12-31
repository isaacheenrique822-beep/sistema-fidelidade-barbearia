// Servidor local: `npm run demo` (com dados de mentira) ou `npm start`.
import { app, init, DEMO } from './app.js';

const PORT = Number(process.env.PORT || 3420), HOST = process.env.HOST || '127.0.0.1';
await init();
app.listen(PORT, HOST, () => {
  const u = `http://localhost:${PORT}`;
  console.log(`\nBarbearia rodando em ${u}`);
  if (DEMO) console.log(`  Comece por aqui: ${u}/demo`);
  console.log(`  Cliente:  ${u}/\n  Barbeiro: ${u}/barbeiro\n  Painel:   ${u}/painel\n`);
});
