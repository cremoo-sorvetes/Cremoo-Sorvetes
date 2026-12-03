import React, { useState } from 'react';
import { MagnifyingGlass, PencilSimple, Plus } from '@phosphor-icons/react';
import { PhotoField } from './product-options';
import { cupSizeOptions, cupVolume } from './cup-sizes.js';
import { CupSizeIcon } from './cup-size-icon';
import { RecipeFields, validRecipe } from './recipe-fields';
import { productRecipe } from './recipe-stock.js';
import { categories, money, posCollections, searchText, startingPrice } from './store';
import { Dialog, Empty, href, ProductPhoto, useShop } from './ui';

function ProductEditor({ product, close }) {
  const { data, setData, tell } = useShop();
  const [photo, setPhoto] = useState(product.photo ?? '');
  const [sizes, setSizes] = useState(() => cupSizeOptions(product.sizes ?? []));
  const [stockMode, setStockMode] = useState(product.stockMode ?? (product.id ? 'unit' : 'recipe'));
  const [recipe, setRecipe] = useState(product.recipe ?? []);
  const [error, setError] = useState('');
  const updateSize = (id, fields) => setSizes(current => current.map(size => size.id === id ? { ...size, ...fields } : size));

  function save(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const name = fields.get('name').trim();
    const sku = fields.get('sku').trim().toUpperCase();
    if (!name || !sku) return setError('Preencha o nome e o SKU.');
    if (data.products.some(item => item.sku === sku && item.id !== product.id)) return setError('Já existe um produto com este SKU.');
    const cleanSizes = sizes.filter(size => size.selected).map(({ selected, priceInput, ...size }) => ({
      ...size, price: priceInput === undefined ? size.price : Math.round(Number(priceInput) * 100)
    }));
    if (stockMode === 'recipe') {
      if (![recipe, ...cleanSizes.map(size => size.recipe ?? [])].every(rows => validRecipe(rows, data.ingredients))) {
        return setError('Confira os insumos e as quantidades da receita.');
      }
      if (fields.has('active') && !(cleanSizes.length ? cleanSizes.every(size => productRecipe({ recipe }, size).length) : recipe.length)) {
        return setError('Vincule insumos a cada tamanho oferecido ou cadastre uma receita padrão para ativar o produto.');
      }
    }

    const details = {
      name, sku, photo, category: fields.get('category'), description: fields.get('description').trim(),
      price: Math.round(Number(fields.get('price')) * 100), active: fields.has('active'),
      featured: fields.has('featured'), sizes: cleanSizes, addonIds: fields.getAll('addon'), stockMode, recipe
    };
    const newId = product.id ? null : crypto.randomUUID();
    setData(current => ({
      ...current,
      products: product.id
        ? current.products.map(item => item.id === product.id ? { ...item, ...details } : item)
        : [...current.products, { ...details, id: newId, stock: 0, minimum: 0 }]
    }));
    close();
    tell(product.id ? 'Produto atualizado.' : 'Produto cadastrado.');
  }

  return <Dialog title={product.id ? 'Editar produto' : 'Novo produto'} close={close}><form onSubmit={save}>
    <label>Nome do produto<input name="name" defaultValue={product.name} required /></label>
    <div className="form-grid">
      <label>SKU<input name="sku" defaultValue={product.sku} required /></label>
      <label>Categoria<select name="category" defaultValue={product.category}>{categories.map(name => <option key={name}>{name}</option>)}</select></label>
    </div>
    <label>Preço base em reais<input name="price" type="number" min="0" step="0.01" defaultValue={(product.price ?? 0) / 100} required /><small>Usado quando o produto não tem tamanhos.</small></label>
    <label>Descrição<textarea name="description" defaultValue={product.description} /></label>
    <PhotoField label="Foto do produto" photo={photo} update={setPhoto} />
    <label>Controle de estoque<select value={stockMode} onChange={event => setStockMode(event.target.value)}>
      <option value="recipe">Produto montado com insumos</option>
      <option value="unit">Item pronto com estoque por unidade</option>
    </select></label>
    {stockMode === 'recipe' && <RecipeFields legend="Receita padrão" recipe={recipe} ingredients={data.ingredients}
      onChange={setRecipe} hint="Informe o consumo por porção. A receita padrão também vale para tamanhos sem receita própria." />}
    <fieldset className="option-group"><legend>Tamanhos dos copos</legend>
      <small>Marque os tamanhos oferecidos e informe o preço final de cada um. A escolha do tamanho é obrigatória na venda.</small>
      {sizes.map(size => <div className="cup-size-editor" key={size.id}>
        <label className="option-row">
          <input type="checkbox" checked={size.selected} onChange={event => updateSize(size.id, { selected: event.currentTarget.checked })} />
          <CupSizeIcon volume={cupVolume(size)} />
          <span>{size.name}</span>
          {!size.volumeMl && <small>Tamanho anterior</small>}
        </label>
        {size.selected && <div className="cup-size-fields">
          <label>Preço de {size.name} em reais
            <input name={`size-price-${size.id}`} type="number" min="0" step="0.01" required
              value={size.priceInput ?? (size.price == null ? '' : size.price / 100)}
              onChange={event => updateSize(size.id, { priceInput: event.currentTarget.value })} />
          </label>
          <PhotoField label={`Foto de ${size.name} (opcional)`} photo={size.photo} update={value => updateSize(size.id, { photo: value })} />
          {stockMode === 'recipe' && <RecipeFields legend={`Receita de ${size.name}`} recipe={size.recipe} ingredients={data.ingredients}
            onChange={value => updateSize(size.id, { recipe: value })} hint="Ao preencher esta receita, ela substitui a receita padrão para este tamanho." />}
        </div>}
      </div>)}
    </fieldset>
    <fieldset className="option-group"><legend>Acompanhamentos oferecidos</legend>
      {!data.addons.length && <small>Cadastre opções no submenu Acompanhamentos para vinculá-las a este produto.</small>}
      {data.addons.map(addon => <label key={addon.id} className="check"><input type="checkbox" name="addon" value={addon.id} defaultChecked={product.addonIds?.includes(addon.id)} />{addon.name} · {money(addon.price)}{!addon.active && ' (desativado)'}</label>)}
    </fieldset>
    <label className="check"><input type="checkbox" name="active" defaultChecked={product.active ?? true} /> Exibir no cardápio e PDV</label>
    <label className="check"><input type="checkbox" name="featured" defaultChecked={product.featured} /> Marcar como destaque</label>
    {error && <p role="alert" className="error">{error}</p>}
    <button className="button primary">Salvar produto</button>
  </form></Dialog>;
}

function ProductOptionList({ items, empty, extra = false }) {
  if (!items.length) return <span className="muted">{empty}</span>;
  return <ul className="catalog-option-list">{items.map(item => <li key={item.id}>
    {!extra && cupVolume(item) ? <CupSizeIcon volume={cupVolume(item)} /> : item.photo && <ProductPhoto photo={item.photo} />}
    <span><b>{item.name}</b>{item.active === false && <small>Desativado</small>}</span>
    <span className="catalog-option-price">{extra ? '+ ' : ''}{money(item.price)}</span>
  </li>)}</ul>;
}

export function PosCollections() {
  const { data, commitData, flushCloud } = useShop();
  const [draft, setDraft] = useState({});
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState('');
  const changed = Object.keys(draft).length > 0;

  async function save(event) {
    event.preventDefault();
    if (!changed || saving) return;
    setSaving(true);
    setFeedback('');
    try {
      const queued = commitData(current => ({
        ...current,
        hiddenPosCollections: posCollections.filter(name => draft[name] ?? current.hiddenPosCollections.includes(name))
      }), { optimistic: false });
      if (queued && await flushCloud()) {
        setDraft({});
        setFeedback('success');
      } else {
        setFeedback('error');
      }
    } finally {
      setSaving(false);
    }
  }

  return <>
    <h1>Coleções do PDV</h1>
    <p className="muted">Escolha quais abas aparecem na tela de vendas. Os produtos continuam disponíveis pela busca.</p>
    <form className="panel pos-collections" onSubmit={save}>
      <fieldset disabled={saving}>
        <legend className="sr-only">Abas da tela de vendas</legend>
        {posCollections.map(name => {
          const active = !(draft[name] ?? data.hiddenPosCollections.includes(name));
          return <label className="pos-collection" key={name}>
            <span>{name}</span>
            <span className="pos-collection-control">
              <span aria-hidden="true" className="muted">{active ? 'Ativa' : 'Inativa'}</span>
              <input type="checkbox" className="sr-only" role="switch" checked={active}
                onChange={event => {
                  const hidden = !event.target.checked;
                  setFeedback('');
                  setDraft(current => {
                    const next = { ...current };
                    if (hidden === data.hiddenPosCollections.includes(name)) delete next[name];
                    else next[name] = hidden;
                    return next;
                  });
                }} />
              <span className="pos-collection-switch" aria-hidden="true" />
            </span>
          </label>;
        })}
      </fieldset>
      <button className="button primary" disabled={saving || !changed}>{saving ? 'Salvando…' : 'Salvar coleções'}</button>
      {feedback === 'error' && <p role="alert" className="error">Não foi possível confirmar o salvamento. Tente novamente.</p>}
      {feedback === 'success' && <p role="status" className="muted">Coleções do PDV salvas.</p>}
    </form>
  </>;
}

export function MenuAdmin() {
  const { data } = useShop();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [visibility, setVisibility] = useState('');
  const [editing, setEditing] = useState(null);
  const products = data.products.filter(product =>
    (!category || category === product.category)
    && (!visibility || product.active === (visibility === 'visible'))
    && searchText(`${product.name} ${product.sku}`).includes(searchText(query)));

  return <>
    <div className="section-heading">
      <div><span className="eyebrow">Cardápio da loja</span><h1>Produtos</h1><p className="muted">Configure o que está à venda no delivery e no PDV.</p></div>
      <div className="row actions">
        <button className="button primary" onClick={() => setEditing({})}><Plus size={19} /> Novo produto</button>
      </div>
    </div>
    <div className="filter-row">
      <label className="search"><MagnifyingGlass /><input aria-label="Buscar por produto ou SKU" placeholder="Produto ou SKU" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <select aria-label="Categoria" value={category} onChange={event => setCategory(event.target.value)}><option value="">Todas as categorias</option>{categories.map(name => <option key={name}>{name}</option>)}</select>
      <select aria-label="Visibilidade no cardápio" value={visibility} onChange={event => setVisibility(event.target.value)}><option value="">Todos os produtos</option><option value="visible">Visíveis</option><option value="hidden">Ocultos</option></select>
    </div>
    {products.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label="Produtos do cardápio"><table className="menu-products-table" role="table">
      <thead role="rowgroup"><tr role="row">{['Produto', 'Preço de venda', 'Tamanhos dos copos', 'Acompanhamentos vinculados', 'Cardápio', 'Ações'].map(label => <th key={label} role="columnheader" scope="col">{label}</th>)}</tr></thead>
      <tbody role="rowgroup">{products.map(product => {
        const sizes = product.sizes ?? [];
        const addons = data.addons.filter(addon => product.addonIds?.includes(addon.id));
        return <tr key={product.id} role="row">
        <td role="cell"><div className="stock-product"><ProductPhoto photo={product.photo} /><div><b>{product.name}</b>
          <small>{product.sku} · {product.category} · {product.stockMode === 'recipe' ? 'Montado' : 'Item pronto'}</small>
          {!sizes.length && !addons.length && <small className="menu-no-options">Sem tamanhos ou adicionais</small>}
        </div></div></td>
        <td role="cell"><span className="menu-cell-label" aria-hidden="true">Preço de venda</span>{product.sizes?.length ? 'Desde ' : ''}{money(startingPrice(product))}</td>
        <td role="cell" className={!sizes.length ? 'menu-empty-options' : undefined}><span className="menu-cell-label" aria-hidden="true">Tamanhos dos copos</span><ProductOptionList items={sizes} empty="Sem tamanhos cadastrados" /></td>
        <td role="cell" className={!addons.length ? 'menu-empty-options' : undefined}><span className="menu-cell-label" aria-hidden="true">Acompanhamentos</span><ProductOptionList items={addons} empty="Nenhum vinculado" extra /></td>
        <td role="cell"><span className={product.active ? 'badge good' : 'badge'}>{product.active ? 'Visível' : 'Oculto'}</span></td>
        <td role="cell"><button className="button outline" aria-label={`Editar ${product.name}`} onClick={() => setEditing(product)}><PencilSimple size={17} />Editar</button></td>
      </tr>;
      })}</tbody>
    </table></div> : <Empty>Nenhum produto encontrado com esses filtros.</Empty>}
    {editing && <ProductEditor product={editing} close={() => setEditing(null)} />}
  </>;
}
