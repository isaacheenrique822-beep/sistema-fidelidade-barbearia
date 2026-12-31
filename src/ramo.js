// Tudo que é específico de BARBEARIA mora aqui: serviços, trilha, missões, prêmios e textos.
// O resto do código (motor do jogo, agenda, telas) não sabe que é uma barbearia.
// Para outro ramo (salão, pet shop, estética), a ideia é trocar só este arquivo.

export const ramo = {
  id: 'barbearia',
  profissional: 'barbeiro',
  timezone: 'America/Sao_Paulo',
};

// carimba: o serviço vale carimbo. contem: o que ele inclui (conta para missões e prêmios).
// min 0 = serviço rápido, feito dentro do horário do principal.
export const SERVICES = [
  { id: 'corte', nome: 'Corte', preco: 45, min: 30, carimba: true, principal: true, contem: ['corte'] },
  { id: 'barba', nome: 'Barba', preco: 35, min: 30, carimba: true, principal: true, contem: ['barba'] },
  { id: 'combo', nome: 'Corte + barba', preco: 70, min: 60, carimba: true, principal: true, contem: ['corte', 'barba'] },
  { id: 'sobrancelha', nome: 'Sobrancelha', preco: 15, min: 0, contem: ['sobrancelha'] },
  { id: 'pezinho', nome: 'Pezinho', preco: 20, min: 0, contem: ['pezinho'] },
  { id: 'hidratacao', nome: 'Hidratação', preco: 25, min: 0, contem: ['hidratacao'] },
  { id: 'pigmentacao', nome: 'Pigmentação', preco: 30, min: 30, contem: ['pigmentacao'] },
];

// Níveis: status por total de visitas. Não zera nunca.
export const LEVELS = [
  { key: 'novato', label: 'Novato', min: 0 },
  { key: 'casa', label: 'Da casa', min: 5 },
  { key: 'veterano', label: 'Veterano', min: 15 },
  { key: 'lenda', label: 'Lenda', min: 40 },
];

// Tamanho da trilha. Chegou no fim, começa outra volta e os prêmios liberam de novo.
export const TRAIL = 20;

// ---------- as 15 gamificações ----------
// tipo 'trilha': libera quando o cliente chega naquele carimbo.
// tipo 'missao': libera quando completa a meta (a conta está em jogo.js, em MISSIONS).
// tipo 'auto':   vale sozinha, sem precisar resgatar.
//
// premio.tipo diz o que acontece quando o barbeiro fecha a conta:
//   item     = entrega algo, não mexe no preço
//   servico  = aquele serviço sai de graça
//   desconto = tira um valor da conta
//   gratis   = zera o corte (ou o combo) e a visita não ganha carimbo
//   passe    = fura-fila: usado na agenda, não na conta
//   agenda   = marca com mais antecedência que os outros
//
// custo: quanto sai do bolso da barbearia, em R$ (estimativa, ajuste com o dono).
export const GAMES = [
  { id: 't3', tipo: 'trilha', casa: 3, icone: 'drink', nome: 'Primeira rodada', como: 'Chegue ao 3º carimbo',
    premio: { tipo: 'item', titulo: 'Bebida da casa', texto: 'Um refri, água ou café enquanto corta' }, custo: 4 },
  { id: 't5', tipo: 'trilha', casa: 5, icone: 'eye', nome: 'Olhar afiado', como: 'Chegue ao 5º carimbo',
    premio: { tipo: 'servico', servico: 'sobrancelha', titulo: 'Sobrancelha grátis', texto: 'Feita na navalha, junto com o corte' }, custo: 5 },
  { id: 't8', tipo: 'trilha', casa: 8, icone: 'razor', nome: 'Na régua', como: 'Chegue ao 8º carimbo',
    premio: { tipo: 'servico', servico: 'pezinho', titulo: 'Pezinho grátis', texto: 'Para dar um trato entre um corte e outro' }, custo: 6 },
  { id: 't10', tipo: 'trilha', casa: 10, icone: 'scissors', nome: 'Por conta da casa', como: 'Chegue ao 10º carimbo',
    premio: { tipo: 'gratis', servico: 'corte', titulo: 'Corte grátis', texto: 'Um corte inteiro por nossa conta' }, custo: 22 },
  { id: 't15', tipo: 'trilha', casa: 15, icone: 'crown', nome: 'Dono da cadeira', como: 'Chegue ao 15º carimbo',
    premio: { tipo: 'passe', titulo: 'Passe livre na agenda', texto: 'Escolha qualquer horário, até um que já tem gente' }, custo: 4 },
  { id: 't20', tipo: 'trilha', casa: 20, icone: 'trophy', nome: 'Lenda da casa', como: 'Complete os 20 carimbos',
    premio: { tipo: 'gratis', servico: 'combo', titulo: 'Corte + barba grátis', texto: 'O serviço completo, e a trilha recomeça' }, custo: 35 },

  { id: 'sequencia', tipo: 'missao', meta: 3, unidade: 'visitas', icone: 'flame', nome: 'Sem perder a régua', como: 'Venha 3 vezes seguidas, com até 30 dias entre uma e outra',
    premio: { tipo: 'item', titulo: 'Toalha quente', texto: 'Toalha quente e massagem no rosto' }, custo: 5 },
  { id: 'tranquila', tipo: 'missao', meta: 3, unidade: 'visitas', icone: 'clock', nome: 'Hora tranquila', como: 'Corte 3 vezes nos horários vazios',
    premio: { tipo: 'desconto', valor: 10, titulo: 'R$ 10 de desconto', texto: 'Descontado na conta' }, custo: 10 },
  { id: 'marcado', tipo: 'missao', meta: 2, unidade: 'vezes', icone: 'calendar', nome: 'Já deixa marcado', como: 'Marque a próxima em até 24 h depois do corte e apareça, 2 vezes',
    premio: { tipo: 'item', titulo: 'Lavagem com massagem', texto: 'Lavagem caprichada antes do corte' }, custo: 4 },
  { id: 'pontual', tipo: 'missao', meta: 5, unidade: 'chegadas', icone: 'check', nome: 'Pontual', como: 'Chegue na hora 5 vezes seguidas',
    premio: { tipo: 'agenda', dias: 60, titulo: 'Agenda antecipada', texto: 'Por 60 dias, marque antes de todo mundo' }, custo: 0 },
  { id: 'completo', tipo: 'missao', meta: 3, unidade: 'vezes', icone: 'stamp', nome: 'Barba, cabelo e bigode', como: 'Faça corte e barba na mesma visita, 3 vezes',
    premio: { tipo: 'item', titulo: 'R$ 15 em produto', texto: 'Para pomada, óleo ou o que preferir' }, custo: 8 },
  { id: 'cardapio', tipo: 'missao', meta: 4, umaVez: true, unidade: 'serviços', icone: 'list', nome: 'Cardápio completo', como: 'Experimente 4 serviços diferentes',
    premio: { tipo: 'servico', servico: 'hidratacao', titulo: 'Hidratação grátis', texto: 'Cabelo ou barba, você escolhe' }, custo: 6 },
  { id: 'parceiro', tipo: 'missao', meta: 1, unidade: 'amigo', icone: 'team', nome: 'Trouxe o parceiro', como: 'Indique um amigo: você ganha R$ 15 e ele também. Vale quando ele cortar pela 1ª vez',
    premio: { tipo: 'desconto', valor: 15, titulo: 'R$ 15 de desconto', texto: 'Descontado na conta' }, custo: 30 },

  { id: 'aniversario', tipo: 'auto', icone: 'cake', nome: 'Semana do rei', como: 'Venha na semana do seu aniversário',
    premio: { tipo: 'carimbo', titulo: 'Carimbo em dobro', texto: 'Cai sozinho, sem precisar resgatar' }, custo: 4 },
  { id: 'genteboa', tipo: 'auto', icone: 'heart', nome: 'Gente boa', como: 'Se alguém usar o passe no seu horário, você é encaixado perto e ganha por isso',
    premio: { tipo: 'carimbo', titulo: '+1 carimbo', texto: 'Cai sozinho, assim que o horário muda' }, custo: 4 },
];

// Provador de cortes: os 5 modelos que o cliente experimenta na própria foto.
// O desenho de cada um está em public/shared/cortes.js, pelo mesmo id.
export const LOOKS = [
  { id: 'degrade', nome: 'Degradê com franja', texto: 'Franja texturizada na testa, lateral sumindo' },
  { id: 'social', nome: 'Social de lado', texto: 'Risca lateral, penteado e alinhado' },
  { id: 'moicano', nome: 'Moicano disfarçado', texto: 'Volume no meio, laterais sumindo' },
  { id: 'topete', nome: 'Topete', texto: 'Volume na frente, jogado para o lado' },
  { id: 'cacheado', nome: 'Cacheado com degradê', texto: 'Cachos soltos em cima, lateral curta' },
];

export const gameById = id => GAMES.find(g => g.id === id);
export const serviceById = id => SERVICES.find(s => s.id === id);

export const RULES = {
  expireDays: 120,        // sem visita por 4 meses, a trilha recomeça (o nível fica)
  claimDays: 90,          // prazo para resgatar um prêmio liberado
  useDays: 60,            // prazo para usar depois de resgatar
  streakGapDays: 30,      // intervalo máximo da missão "Sem perder a régua"
  rebookHours: 24,        // prazo da missão "Já deixa marcado"
  lateMinutes: 5,         // tolerância da missão "Pontual"
  undoMinutes: 10,        // tempo para o barbeiro desfazer
  slotMinutes: 30,
  bookDays: 15,           // até quantos dias à frente todo mundo marca
  bookDaysPerk: 45,       // com a "Agenda antecipada"
  leadMinutes: 30,        // antecedência mínima para marcar
  maxOpen: 2,             // horários abertos por cliente
  otpTtlMinutes: 10,
  otpMaxAttempts: 5,
};

export function levelFor(visits) {
  let lv = LEVELS[0];
  for (const l of LEVELS) if (visits >= l.min) lv = l;
  const next = LEVELS.find(l => l.min > visits) || null;
  return { ...lv, next, toNext: next ? next.min - visits : 0 };
}
