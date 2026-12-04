import { marketingPreferences } from '../src/marketing-preferences.js';

const DAY = 86400000;
export const campaigns = {
  welcome: { label: 'Primeiro pedido', title: 'Qual vai ser sua primeira colherada?', intro: 'Do cremoso ao crocante, o cardápio está pronto para a sua estreia.', button: 'Explorar o cardápio' },
  second: { label: 'Segundo pedido', title: 'A próxima colherada pode ser diferente', intro: 'Se ficou com vontade de repetir, vale experimentar outro tamanho ou acrescentar uma cobertura.', button: 'Montar meu pedido' },
  favorite: { label: 'Favorito', title: 'Seu favorito está no cardápio', intro: 'Revisite o sabor que você mais pediu ou mude os acompanhamentos para descobrir outra combinação.', button: 'Ver meu favorito' },
  routine: { label: 'Hora de pedir de novo', title: 'Vai uma pausa cremosa?', intro: 'Se hoje der vontade de sorvete, você pode partir de uma combinação que já conhece.', button: 'Escolher meu sorvete' },
  explore: { label: 'Explorador de sabores', title: 'Qual sabor falta provar?', intro: 'Faça uma combinação diferente e explore os sabores disponíveis no cardápio.', button: 'Descobrir sabores' },
  loyal: { label: 'Cliente frequente', title: 'Obrigado por voltar à CREMOO', intro: 'Você já fez da CREMOO parte de vários momentos. Sua próxima combinação começa no cardápio.', button: 'Ver o cardápio' },
  missing: { label: 'Sentimos sua falta', title: 'Faz tempo que não tomamos sorvete juntos', intro: 'Quando bater vontade, confira o que está disponível hoje e monte seu copo do seu jeito.', button: 'Ver o cardápio de hoje' },
  winback: { label: 'Convite para voltar', title: 'Que tal uma nova combinação?', intro: 'Quer voltar com um clássico ou experimentar algo diferente? Seu próximo pedido pode começar com o sabor que mais combina com o seu dia.', button: 'Voltar à CREMOO' }
};

export function learnPurchases(allOrders, userId, now = Date.now()) {
  const orders = allOrders.filter(order => order.customerId === userId &&
    ((order.channel === 'Delivery' && order.onlinePayment?.state === 'paid' && order.onlinePayment.mode !== 'sandbox' && order.status !== 'Cancelado')
      || (order.channel === 'PDV' && order.status === 'Concluído')))
    .map(order => ({ ...order, timestamp: Date.parse(order.created) }))
    .filter(order => Number.isFinite(order.timestamp) && order.timestamp <= now)
    .sort((a, b) => b.timestamp - a.timestamp);
  const recent = orders.filter(order => now - order.timestamp <= 120 * DAY);
  const items = new Map();
  for (const order of recent) {
    for (const id of new Set((order.items ?? []).map(item => item.id).filter(Boolean))) {
      items.set(id, (items.get(id) ?? 0) + 1);
    }
  }
  const [favoriteId, favoriteCount] = [...items].sort((a, b) => b[1] - a[1])[0] ?? [];
  const purchaseDays = [...new Set(recent.map(order => Math.floor(order.timestamp / DAY)))];
  const gaps = purchaseDays.slice(1).map((day, index) => purchaseDays[index] - day).sort((a, b) => a - b);
  const interval = gaps.length < 2 ? null : gaps[Math.floor(gaps.length / 2)];
  return { count: orders.length, recent: recent.length, days: orders.length ? Math.floor((now - orders[0].timestamp) / DAY) : null,
    distinct: items.size, favoriteId: favoriteCount >= 2 ? favoriteId : null, interval };
}

export function selectCampaign(profile) {
  if (!profile.count) return 'welcome';
  if (profile.days >= 60) return 'winback';
  if (profile.days >= 30) return 'missing';
  if (profile.count === 1) return 'second';
  if (profile.interval && profile.days >= profile.interval) return 'routine';
  if (profile.recent >= 5 && profile.days < 7) return 'loyal';
  if (profile.favoriteId) return 'favorite';
  return profile.distinct >= 3 ? 'explore' : 'routine';
}

const escape = value => String(value).replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);

export function marketingEmail(id, { name, profile, favorite, origin }) {
  const { title, intro, button, label } = campaigns[id];
  const choices = marketingPreferences(profile);
  const firstName = typeof name === 'string' ? name.trim().split(/\s+/)[0].slice(0, 32) : '';
  const greeting = firstName
    ? (choices.gender === 'woman' ? 'Bem-vinda, ' : choices.gender === 'man' ? 'Bem-vindo, ' : 'Olá, ') + firstName + '!'
    : 'Olá!';
  const occasion = {
    single: 'Monte seu copo no tamanho que der vontade.',
    dating: 'Se a ideia for um encontro, escolham um sabor para cada um.',
    married: 'Para uma sobremesa a dois, cada pessoa pode montar a própria combinação.'
  }[choices.relationship];
  const tempo = {
    '18-24': 'Experimente misturar sabores e coberturas no mesmo copo.',
    '25-34': 'Deixe a sobremesa pronta para a próxima pausa.',
    '35-44': 'Escolha o tamanho de acordo com o momento.',
    '45-59': 'Combine um sabor conhecido com um acompanhamento diferente.',
    '60+': 'Comece pelo sabor de que você mais gosta e monte o copo no seu ritmo.'
  }[choices.ageRange];
  const descriptions = [intro, id === 'favorite' && favorite ? 'Uma sugestão para começar: ' + favorite + '.' : null, occasion ?? tempo, occasion && tempo].filter(Boolean);
  const base = new URL(origin);
  const catalog = new URL('/#/delivery', base);
  const preferences = new URL('/#/profile', base);
  const logo = new URL('/art/cremoo-logo-fundo-creme.png', base);
  const html = `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;background:#f8efdd;color:#321916;font-family:Arial,sans-serif"><table role="presentation" width="100%" cellspacing="0" cellpadding="0"><tr><td align="center" style="padding:24px 12px"><table role="presentation" width="100%" cellspacing="0" cellpadding="0" style="max-width:580px;background:#fffaf1;border-radius:20px"><tr><td align="center" style="padding:24px;background:#fbedd4;border-radius:20px 20px 0 0"><img src="${escape(logo)}" width="156" alt="CREMOO"></td></tr><tr><td style="padding:28px;line-height:1.55;font-size:16px"><p style="color:#b81035;font-weight:bold">${escape(greeting)}</p><h1 style="line-height:1.12;font-size:32px">${escape(title)}</h1>${descriptions.map(line => `<p>${escape(line)}</p>`).join('')}<p style="margin:28px 0"><a href="${escape(catalog)}" style="display:inline-block;background:#b81035;color:#fff;text-decoration:none;border-radius:24px;padding:12px 20px;font-weight:bold">${escape(button)}</a></p></td></tr><tr><td style="padding:16px 28px 24px;color:#65473e;font-size:14px">CREMOO · <a href="${escape(preferences)}" style="color:#a10d2c">Preferências de e-mail e descadastro</a></td></tr></table></td></tr></table></body></html>`;
  return { id, label, subject: title, html, text: [greeting, title, ...descriptions, button + ' ' + catalog, 'Descadastro ' + preferences].join('\n\n') };
}
