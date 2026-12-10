import { marketingPreferences } from '../src/marketing-preferences.js';
import { campaignLayout } from './email-layout.js';

const DAY = 86400000;
export const campaigns = {
  welcome: { label: 'Primeiro pedido', title: 'Qual vai ser sua primeira colherada?', intro: 'Do cremoso ao crocante, o cardápio está pronto para a sua estreia.', button: 'Explorar o cardápio' },
  second: { label: 'Segundo pedido', title: 'A próxima colherada pode ser diferente', intro: 'Se ficou com vontade de repetir, vale experimentar outro tamanho ou acrescentar uma cobertura.', button: 'Montar meu pedido' },
  favorite: { label: 'Favorito', title: 'Seu favorito está no cardápio', intro: 'Revisite o sabor que você mais pediu ou mude os acompanhamentos para descobrir outra combinação.', button: 'Ver meu favorito' },
  routine: { label: 'Hora de pedir de novo', title: 'Vai uma pausa cremosa?', intro: 'Se hoje der vontade de sorvete, você pode partir de uma combinação que já conhece.', button: 'Escolher meu sorvete' },
  explore: { label: 'Explorador de sabores', title: 'Qual sabor falta provar?', intro: 'Faça uma combinação diferente e explore os sabores disponíveis no cardápio.', button: 'Descobrir sabores' },
  loyal: { label: 'Cliente frequente', title: 'Obrigado por voltar à MooBerry', intro: 'Você já fez da MooBerry parte de vários momentos. Sua próxima combinação começa no cardápio.', button: 'Ver o cardápio' },
  missing: { label: 'Sentimos sua falta', title: 'Faz tempo que não tomamos sorvete juntos', intro: 'Quando bater vontade, confira o que está disponível hoje e monte seu copo do seu jeito.', button: 'Ver o cardápio de hoje' },
  winback: { label: 'Convite para voltar', title: 'Que tal uma nova combinação?', intro: 'Quer voltar com um clássico ou experimentar algo diferente? Seu próximo pedido pode começar com o sabor que mais combina com o seu dia.', button: 'Voltar à MooBerry' }
};

export function learnPurchases(allOrders, userId, now = Date.now()) {
  const orders = allOrders.filter(order => order.customerId === userId &&
    ((order.channel === 'Delivery' && order.onlinePayment?.state === 'paid' && order.onlinePayment.mode !== 'sandbox' && order.status !== 'Cancelado')
      || (order.channel === 'PDV' && order.status === 'Concluído')))
    .map(order => ({ ...order, timestamp: Date.parse(order.created) }))
    .filter(order => Number.isFinite(order.timestamp) && order.timestamp <= now)
    .sort((a, b) => b.timestamp - a.timestamp);
  const recent = orders.filter(order => now - order.timestamp <= 120 * DAY);
  const totals = new Map();
  for (const order of orders) {
    for (const { id, qty, name } of order.items ?? []) {
      if (!id || !Number.isSafeInteger(qty) || qty <= 0) continue;
      const previous = totals.get(id);
      totals.set(id, { id, name: previous?.name || name, qty: (previous?.qty ?? 0) + qty });
    }
  }
  const [mostOrdered] = [...totals.values()].sort((a, b) => b.qty - a.qty);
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
    distinct: items.size, favoriteId: favoriteCount >= 2 ? favoriteId : null, interval, mostOrdered: mostOrdered ?? null,
    lastOrderId: orders[0]?.id ?? null, lastPurchase: orders[0]?.timestamp ?? null };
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

export function marketingEmail(id, { name, profile, favorite, origin, purchases, coupon, copy, subject, unsubscribe }) {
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
  const last = purchases?.lastPurchase ? new Intl.DateTimeFormat('pt-BR', { day: 'numeric', month: 'long', timeZone: 'America/Sao_Paulo' })
    .format(purchases.lastPurchase) : '';
  const starter = favorite && purchases?.count > 1
    ? (id === 'missing' || id === 'winback'
        ? favorite + ' apareceu algumas vezes nos seus pedidos. Se bateu saudade, dá para começar por ele.'
        : favorite + ' já apareceu mais de uma vez nos seus pedidos. Que tal repetir ou mudar a cobertura desta vez?')
    : id === 'second' && last ? 'Seu primeiro pedido foi em ' + last + '. Se gostou da combinação, dá para repetir ou experimentar outro sabor.' : intro;
  const words = { nome: firstName || 'cliente', favorito: favorite || 'um sabor do cardápio',
    dias: purchases?.days == null ? 'ainda sem pedidos' : String(purchases.days), pedidos: String(purchases?.count ?? 0) };
  const personalize = message => message?.replace(/\{(nome|favorito|dias|pedidos)\}/g, (_, key) => words[key]) ?? '';
  const custom = personalize(copy);
  const emailSubject = personalize(subject).replace(/[\r\n]+/g, ' ').trim().slice(0, 160) || title;
  const descriptions = [custom || starter, occasion ?? tempo, occasion && tempo].filter(Boolean);
  const base = new URL(origin);
  const catalog = new URL('/#/delivery', base);
  const preferences = new URL('/#/profile', base);
  if (coupon) {
    catalog.searchParams.set('cupom', coupon.code);
    const amount = coupon.type === 'percent' ? (coupon.amount / 100).toLocaleString('pt-BR') + '%'
      : (coupon.amount / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
    descriptions.push(`Use ${coupon.code} para ganhar ${amount} de desconto no delivery.`);
    if (coupon.minimum) descriptions.push('Válido em pedidos a partir de ' + (coupon.minimum / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' }) + ' em produtos.');
    if (coupon.expires) descriptions.push('Use até ' + coupon.expires.split('-').reverse().join('/') + '.');
  }
  const html = campaignLayout(id, { title, label, greeting, descriptions, button, catalog, preferences, origin: base, unsubscribe });
  return { id, label, subject: emailSubject, html, text: [greeting, title, ...descriptions, button + ' ' + catalog,
    'Descadastro ' + (unsubscribe || preferences)].join('\n\n') };
}
