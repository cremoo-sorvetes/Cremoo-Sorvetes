const demoAddons = [
  ['demo-calda-chocolate', 'Calda de chocolate · Demo', 250],
  ['demo-granola', 'Granola crocante · Demo', 300],
  ['demo-morango', 'Morangos frescos · Demo', 450],
  ['demo-cookie', 'Pedaços de cookie · Demo', 400],
  ['demo-granulado', 'Granulado · Demo', 0]
].map(([id, name, price]) => ({ id, name, price, active: true, photo: '' }));

const demoProducts = [
  {
    id: 'demo-copo-duo', sku: 'DEMO-01', name: 'Copo Duo · Demo', category: 'Sorvetes',
    photo: 'duo', description: 'Sorvete de chocolate e morango com adicionais à escolha.',
    stock: 20, sizes: [['250 ml', 1290, 'duo'], ['350 ml', 1690, ''], ['500 ml', 2190, '']],
    addonIds: ['demo-calda-chocolate', 'demo-granola', 'demo-morango', 'demo-granulado']
  },
  {
    id: 'demo-milkshake-morango', sku: 'DEMO-02', name: 'Milkshake de Morango · Demo', category: 'Milkshakes',
    photo: 'shake', description: 'Milkshake de morango batido com sorvete.',
    stock: 12, sizes: [['300 ml', 1790, 'shake'], ['500 ml', 2390, '']],
    addonIds: ['demo-calda-chocolate', 'demo-morango', 'demo-cookie']
  },
  {
    id: 'demo-sundae-chocolate', sku: 'DEMO-03', name: 'Sundae de Chocolate · Demo', category: 'Sorvetes',
    photo: 'sundae', description: 'Sorvete de creme com calda de chocolate.',
    stock: 16, sizes: [['200 ml', 1490, 'sundae'], ['350 ml', 1990, '']],
    addonIds: ['demo-granola', 'demo-cookie', 'demo-granulado']
  }
].map(product => ({
  ...product, active: true, featured: false, minimum: 0, price: product.sizes[0][1],
  sizes: product.sizes.map(([name, price, photo]) => ({ id: name.replace(' ', '-'), name, price, photo }))
}));

export function withDemoCatalog(data) {
  if (data.demoCatalogVersion === 1) return data;

  return {
    ...data,
    demoCatalogVersion: 1,
    products: [...demoProducts.filter(demo => !data.products.some(product => product.id === demo.id)), ...data.products],
    addons: [...demoAddons.filter(demo => !data.addons.some(addon => addon.id === demo.id)), ...data.addons]
  };
}
