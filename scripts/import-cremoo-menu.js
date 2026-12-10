import { access } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { isDeepStrictEqual } from 'node:util';
import { changeShop, cloudDatabase, loadShop } from '../server/cloud-store.js';
import { searchText } from '../src/store.js';

const grams = name => [name, 'g'];
const liquid = name => [name, 'ml'];
const unit = name => [name, 'un.'];
const cup = volume => unit(`Copo ${volume} ml`);
const base = flavor => grams(`Base de sorvete · ${flavor}`);
const milk = liquid('Leite');
const acai = grams('Base de açaí');
const condensed = liquid('Leite condensado');
const sprinkles = grams('Granulado de chocolate');
const confetti = grams('Confeitos coloridos');
const mms = grams('M&M’s');
const coconut = grams('Coco ralado');
const whipped = grams('Chantilly');
const peanut = grams('Paçoca');
const powdered = grams('Leite em pó');
const malt = grams('Ovomaltine');
const hazelnut = grams('Creme de avelã');
const nutella = grams('Nutella');
const pistachio = grams('Creme de pistache');
const caramel = liquid('Calda de caramelo');
const strawberrySauce = liquid('Calda de morango');
const chocolateSauce = liquid('Calda de chocolate');
const oreo = grams('Biscoito Oreo');
const kitkat = grams('KitKat');
const ninho = grams('Creme de Ninho');
const dulce = grams('Doce de leite');
const dream = grams('Sonho de Valsa');
const gold = grams('Ouro Branco');
const strawberry = grams('Morango');
const banana = grams('Banana');
const coffee = liquid('Café');
const milkCream = liquid('Creme de leite');
const flakes = grams('Flocos de chocolate');
const chocolateShavings = grams('Raspas de chocolate');
const casquinha = unit('Casquinha de wafer');
const cascao = unit('Cascão de waffle');

const choice = (name, ...ingredients) => ({ name, ingredients, price: 0 });
const ingredientChoice = ingredient => choice(ingredient[0], ingredient);
const extra = (ingredient, price) => ({ ...ingredientChoice(ingredient), price });
const sorvete = (...names) => names.map(name => choice(name, base(name)));
const group = (name, options, min = 0, max = 1) => ({ name, min, max, options });
const flavors = options => group('Sabor', options, 1);
const toppings = ingredients => group('Cobertura', ingredients.map(ingredientChoice));
const coneFlavors = flavors([...sorvete('Baunilha', 'Chocolate'), choice('Açaí', acai),
  choice('Baunilha com chocolate', base('Baunilha'), base('Chocolate')), choice('Baunilha com açaí', base('Baunilha'), acai)]);
const coneToppings = toppings([peanut, confetti, sprinkles, condensed, strawberrySauce, flakes, mms]);
const coneRims = group('Recheio da borda', [nutella, dulce, grams('Creme de Ovomaltine'), pistachio,
  grams('Creme Cremoso Negro'), dream, grams('Pasta de amendoim')].map(ingredientChoice), 1);
const smallConeFlavors = flavors([...sorvete('Baunilha', 'Morango', 'Chocolate', 'Sensação'), ...[malt, condensed, hazelnut].map(ingredientChoice)]);
const premiumFlavors = flavors([...sorvete('Chocolate', 'Morango'), ...[malt, ninho, coffee, hazelnut,
  grams('Doce de pistache'), oreo, dream, kitkat].map(ingredientChoice)]);
const shakeFlavors = flavors([...sorvete('Creme', 'Chocolate', 'Morango', 'Flocos', 'Napolitano', 'Coco', 'Pistache'),
  ...[malt, dream, oreo, gold, grams('Brigadeiro'), kitkat, ninho, dulce, hazelnut].map(ingredientChoice)]);
const fruitFlavors = flavors([choice('Maracujá', grams('Polpa de maracujá')), ingredientChoice(strawberry), ingredientChoice(grams('Abacaxi'))]);
const supremeFlavors = flavors([oreo, dream, gold, grams('Kinder Bueno'), kitkat, malt].map(ingredientChoice));
const maxFlavors = flavors([
  choice('Frutas e Ninho', strawberry, banana, ninho), choice('Ninho e creme de avelã', ninho, hazelnut),
  choice('Oreo e Sonho de Valsa', oreo, dream), choice('Sensação e chocolate branco', base('Sensação'), grams('Chocolate branco')),
  choice('Avelã e chocolate belga', hazelnut, grams('Chocolate belga')), choice('Pistache e caramelo', pistachio, caramel),
  choice('Nutella e Oreo', nutella, oreo), choice('Ovomaltine e KitKat', malt, kitkat)
]);
const acaiIncludedOptions = [peanut, grams('Granola'), grams('Sorvete'), banana, grams('Sucrilhos'), condensed,
  grams('Cereja artificial'), grams('Farinha láctea'), strawberrySauce, grams('Amendoim'), confetti].map(ingredientChoice);
const acaiSpecials = [
  [300, [grams('Gotas de chocolate'), grams('Leite Ninho'), dream]],
  [600, [whipped, grams('Cereja (fruta)'), strawberry, mms, grams('Creme de Ovomaltine'), nutella, ninho]]
].map(([price, ingredients]) => group(`Adicionais especiais · R$ ${price / 100},00`,
  ingredients.map(ingredient => extra(ingredient, price)), 0, ingredients.length));
const acaiGroups = [
  { ...group('Adicionais comuns', acaiIncludedOptions, 0, acaiIncludedOptions.length), includedCount: 3, extraPrice: 250 },
  ...acaiSpecials
];
const kidsFlavors = flavors([...sorvete('Morango', 'Chocolate', 'Baunilha'),
  choice('Misto de morango e chocolate', base('Morango'), base('Chocolate')),
  choice('Misto de morango e baunilha', base('Morango'), base('Baunilha')),
  choice('Misto de chocolate e baunilha', base('Chocolate'), base('Baunilha'))]);

const menu = [
  { key: 'cascao-grande', name: 'Cascão Grande', price: 800, ingredients: [cascao], groups: [coneFlavors, coneToppings], description: 'Cascão crocante com sorvete expresso no sabor escolhido.' },
  { key: 'cascao-especial', name: 'Cascão Especial', price: 900, ingredients: [cascao], groups: [coneFlavors, coneToppings], description: 'Cascão de waffle com sorvete expresso e opção de cobertura.' },
  { key: 'cascao-recheado', name: 'Cascão Recheado', price: 900, ingredients: [cascao], groups: [coneFlavors, coneRims], description: 'Cascão com borda recheada e sorvete expresso.' },
  { key: 'cascao-trufado', name: 'Cascão Trufado', price: 1100, ingredients: [cascao], groups: [coneFlavors, coneRims], description: 'Cascão com recheio de borda à escolha e sorvete expresso.' },
  { key: 'casquinha', name: 'Casquinha Tradicional', price: 500, ingredients: [casquinha], groups: [smallConeFlavors], description: 'Casquinha crocante com sabor à escolha.' },
  { key: 'casquinha-cobertura', name: 'Casquinha com Cobertura', price: 800, ingredients: [casquinha], groups: [smallConeFlavors, group('Cobertura', [chocolateSauce, caramel, hazelnut, condensed].map(ingredientChoice), 1)], description: 'Casquinha acompanhada de uma cobertura à escolha.' },
  { key: 'cremoo-frutas', name: 'MooBerry Frutas', ingredients: [base('Baunilha'), unit('Copo sobremesa')], groups: [fruitFlavors], description: 'Sorvete cremoso com maracujá, morango ou abacaxi.' },
  { key: 'cremoo-supremo', name: 'MooBerry Supremo', sizes: [[350, 890]], ingredients: [base('Baunilha')], groups: [supremeFlavors], description: 'Copo de sorvete cremoso com o sabor escolhido.' },
  { key: 'sundae-tradicional', name: 'Sundae Tradicional', sizes: [[50, 600], [100, 899]], ingredients: [], groups: [flavors([...sorvete('Baunilha', 'Chocolate', 'Morango'), ...[caramel, malt].map(ingredientChoice)]), toppings([strawberrySauce, caramel, chocolateSauce, hazelnut, malt, peanut, mms, coconut])], description: 'Sundae com sabor escolhido e opção de cobertura.' },
  { key: 'kids', name: 'MooBerry Kids', price: 800, ingredients: [unit('Copo sobremesa')], groups: [kidsFlavors, toppings([sprinkles, confetti, mms, condensed, coconut])], description: 'Sorvete em copo para escolher o sabor e a cobertura.' },
  { key: 'max-bom', name: 'Max Bom', sizes: [[500, 1490]], ingredients: [base('Baunilha')], groups: [maxFlavors], description: 'Copo de 500 ml com uma combinação de dois sabores.' },
  { key: 'max-bom-acai', name: 'Max Bom Açaí', category: 'Açaí', sizes: [[300, 1690]], ingredients: [acai, milkCream, condensed, milk, powdered, peanut], description: 'Açaí com creme de leite, leite condensado, leite, leite em pó e paçoca.' },
  { key: 'monte-seu-acai', name: 'Monte seu Açaí', category: 'Açaí', sizes: [[300, 1490], [400, 1690], [500, 1890]], ingredients: [acai], groups: acaiGroups, description: 'Monte seu açaí com até 3 adicionais comuns grátis. A partir do 4º, pague R$ 2,50 por adicional comum. Especiais de R$ 3,00 ou R$ 6,00 à parte.' },
  { key: 'cone-cremoo', name: 'Cone Cremoo', category: 'Açaí', ingredients: [cascao, acai, condensed, grams('Biscoito de Ovomaltine'), hazelnut], description: 'Cone com açaí, creme de avelã, leite condensado e biscoito de Ovomaltine.' },
  { key: 'shake-mix', name: 'Shake Mix Cremoo', category: 'Milkshakes', sizes: [[150, 700]], ingredients: [acai, strawberry, condensed, sprinkles, powdered, malt], description: 'Shake de açaí e morango com leite condensado, granulado, leite em pó e Ovomaltine.' },
  { key: 'milk-shake-premium', name: 'Milk-Shake Premium', category: 'Milkshakes', sizes: [[230, 1290], [400, 1890], [770, 2490]], ingredients: [milk, base('Creme')], groups: [premiumFlavors], description: 'Milk-shake cremoso da linha Premium. Escolha um tamanho e um sabor.' },
  { key: 'milk-shake', name: 'Milk-Shake Tradicional', category: 'Milkshakes', sizes: [[350, 1290], [550, 1590], [770, 1990], [1000, 2490]], ingredients: [milk, base('Creme')], groups: [shakeFlavors, toppings([chocolateSauce, strawberrySauce, hazelnut, condensed, sprinkles])], description: 'Milk-shake batido na hora, com sabor à escolha e opção de cobertura.' },
  { key: 'cafe-gelado-liso', name: 'Café Gelado Liso', category: 'Bebidas', ingredients: [coffee, milk, unit('Copo para bebida gelada')], description: 'Café gelado e leite, sem adicionais.' },
  { key: 'cafe-gelado-especial', name: 'Café Gelado Especial', category: 'Bebidas', ingredients: [coffee, milk, whipped, chocolateShavings, caramel, unit('Copo para bebida gelada')], description: 'Café gelado com leite, chantilly, raspas de chocolate e calda de caramelo.' }
];

const compactName = name => searchText(name).replace(/\s+/g, '');
const hash = value => createHash('sha256').update(value).digest('hex').slice(0, 14);
const asset = key => `/art/cardapio/${key}.webp`;

export function mergeCremooMenu(current, { updateAcai = false } = {}) {
  const ingredients = [...current.ingredients];
  const addons = [...current.addons];
  const products = [...current.products];
  function stockId([name, unit]) {
    const existing = ingredients.find(item => item.unit === unit && compactName(item.name) === compactName(name));
    if (existing) return existing.id;
    const code = hash(unit + name);
    const row = { id: `cardapio-insumo-${code}`, sku: `CRE-I-${code.toUpperCase()}`, name, unit, stock: 0, minimum: 0 };
    ingredients.push(row);
    return row.id;
  }
  function addonId(option) {
    const ingredientIds = option.ingredients.map(stockId);
    const id = 'cardapio-adicional-' + hash(JSON.stringify([option.name, option.price, option.ingredients]));
    if (!addons.some(item => item.id === id)) {
      const sameItem = addons.find(item => item.name === option.name && isDeepStrictEqual(item.ingredientIds, ingredientIds));
      addons.push({ id, name: option.name, price: option.price, active: true, ingredientIds,
        ...(sameItem?.photo && { photo: sameItem.photo }), ...(sameItem?.recipe && { recipe: sameItem.recipe }),
        ...(sameItem?.retailPrice && { retailPrice: sameItem.retailPrice }) });
    }
    return id;
  }
  const selected = updateAcai ? menu.filter(product => product.key === 'monte-seu-acai') : menu;
  for (const product of selected) {
    const id = 'cardapio-' + product.key;
    const index = products.findIndex(item => item.id === id || compactName(item.name) === compactName(product.name));
    const configure = () => {
      const optionGroups = (product.groups ?? []).map(({ options, ...rules }) => ({ ...rules, addonIds: options.map(addonId) }));
      return { optionGroups, addonIds: optionGroups.flatMap(group => group.addonIds), description: product.description };
    };
    if (index !== -1) {
      if (updateAcai) products[index] = { ...products[index], ...configure() };
      continue;
    }
    if (updateAcai) throw new Error('O produto Monte seu Açaí não foi encontrado.');
    const sizes = (product.sizes ?? []).map(([volumeMl, price]) => ({ id: `cup-${volumeMl}`,
      volumeMl, name: volumeMl === 1000 ? '1 L' : `${volumeMl} ml`, price }));
    const ingredientIds = [...new Set([...product.ingredients, ...sizes.map(size => cup(size.volumeMl))].map(stockId))];
    const active = product.price != null || sizes.length > 0;
    products.push({ id, sku: `CRE-${product.key.toUpperCase()}`, name: product.name, category: product.category ?? 'Sorvetes',
      price: product.price ?? null, photo: asset(product.key), sizes, ingredientIds,
      ...configure(), active, stock: 0, minimum: 0, stockMode: 'recipe',
      ...(!active && { catalogReview: 'O cardápio de referência não informa este preço. Preencha o preço antes de publicar.' }) });
  }
  const summary = { products: products.length - current.products.length, addons: addons.length - current.addons.length,
    ingredients: ingredients.length - current.ingredients.length, drafts: products.filter(item => item.id.startsWith('cardapio-') && !item.active).map(item => item.name) };
  if (updateAcai) summary.updated = !isDeepStrictEqual(products, current.products);
  return { data: { ...current, products, addons, ingredients }, summary };
}

if (process.argv[1] && pathToFileURL(process.argv[1]).href === import.meta.url) {
  const db = cloudDatabase();
  const options = { updateAcai: process.argv.includes('--monte-seu-acai') };
  if (process.argv.includes('--apply')) {
    if (!options.updateAcai) await Promise.all(menu.map(product => access(new URL(`../public${asset(product.key)}`, import.meta.url))));
    const result = await changeShop(db, current => {
      const next = mergeCremooMenu(current, options);
      return next.summary.products || next.summary.updated || next.summary.addons || next.summary.ingredients ? next : { summary: next.summary };
    });
    console.log(JSON.stringify(result.summary));
  } else {
    console.log(JSON.stringify(mergeCremooMenu((await loadShop(db)).data, options).summary));
  }
}
