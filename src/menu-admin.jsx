import React, { useState } from 'react';
import { MagnifyingGlass, PencilSimple, Plus, Trash } from '@phosphor-icons/react';
import { PhotoField } from './product-options';
import { cupSizeOptions, cupVolume } from './cup-sizes.js';
import { CupSizeIcon } from './cup-size-icon';
import { ProductSupply } from './product-supply';
import { saleAvailability } from './recipe-stock.js';
import { categories, money, posCollections, searchText, startingPrice } from './store';
import { paidAddonCollection } from './paid-addons';
import { Dialog, Empty, href, ProductPhoto, useShop } from './ui';

function ProductEditor({ product, close }) {
  const { data, commitData, flushCloud, tell } = useShop();
  const [photo, setPhoto] = useState(product.photo ?? '');
  const [sizes, setSizes] = useState(() => cupSizeOptions(product.sizes ?? []));
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const updateSize = (id, fields) => setSizes(current => current.map(size => size.id === id ? { ...size, ...fields } : size));

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const name = fields.get('name').trim();
    const sku = fields.get('sku').trim().toUpperCase();
    if (!name || !sku) return setError('Preencha o nome e o SKU.');
    if (data.products.some(item => item.sku === sku && item.id !== product.id)) return setError('Já existe um produto com este SKU.');
    const cleanSizes = sizes.filter(size => size.selected).map(({ selected, priceInput, ...size }) => ({
      ...size, price: priceInput === undefined ? size.price : Math.round(Number(priceInput) * 100)
    }));
    const price = fields.get('price') === '' ? null : Math.round(Number(fields.get('price')) * 100);
    const active = fields.has('active');
    if (active && !cleanSizes.length && price == null) return setError('Informe o preço antes de exibir este produto.');
    const addonIds = fields.getAll('addon');
    const optionGroups = (product.optionGroups ?? []).map((group, index) => ({
      ...group, addonIds: group.addonIds.filter(id => addonIds.includes(id)),
      min: Number(fields.get(`group-min-${index}`)), max: Math.min(Number(fields.get(`group-max-${index}`)), group.addonIds.filter(id => addonIds.includes(id)).length)
    })).filter(group => group.addonIds.length || group.min);
    if (optionGroups.some(group => group.min > group.max || group.min > group.addonIds.length)) {
      return setError('Confira os limites e os acompanhamentos selecionados para cada grupo.');
    }
    const details = {
      name, sku, photo, category: fields.get('category'), description: fields.get('description').trim(),
      preparation: fields.get('preparation').trim(),
      price, active, featured: fields.has('featured'), sizes: cleanSizes, addonIds, optionGroups
    };
    const newId = product.id ? null : crypto.randomUUID();
    setSaving(true);
    setError('');
    try {
      const queued = commitData(current => ({
        ...current,
        products: product.id
          ? current.products.map(item => item.id === product.id ? {
            ...item, ...details,
            sizes: cleanSizes.map(size => ({ ...size, recipe: item.sizes?.find(saved => saved.id === size.id)?.recipe ?? size.recipe }))
          } : item)
          : [...current.products, { ...details, id: newId, stock: 0, minimum: 0, stockMode: 'recipe' }]
      }), { optimistic: false });
      if (!queued || !await flushCloud()) return setError('Não foi possível confirmar a gravação. Tente novamente.');
      close();
      tell(product.id ? 'Produto atualizado.' : 'Produto cadastrado.');
    } finally { setSaving(false); }
  }

  return <Dialog title={product.id ? 'Editar produto' : 'Novo produto'} close={() => { if (!saving) close(); }}><form onSubmit={save}>
    <label>Nome do produto<input name="name" defaultValue={product.name} required /></label>
    <div className="form-grid">
      <label>SKU<input name="sku" defaultValue={product.sku} required /></label>
      <label>Categoria<select name="category" defaultValue={product.category}>{categories.map(name => <option key={name}>{name}</option>)}</select></label>
    </div>
    <label>Preço base em reais<input name="price" type="number" min="0" step="0.01" defaultValue={product.price == null ? '' : product.price / 100} /><small>Usado quando o produto não tem tamanhos.</small></label>
    <label>Descrição<textarea name="description" defaultValue={product.description} /></label>
    {product.catalogReview && <p className="notice">{product.catalogReview}</p>}
    <label>Instruções de preparo<textarea name="preparation" defaultValue={product.preparation} maxLength={600} rows={4}
      placeholder="Ex. Coloque a cobertura no fundo do copo. Adicione o sorvete e finalize com os adicionais." />
      <small>Use uma linha por etapa. O texto fica na comanda de copa.</small></label>
    <PhotoField label="Foto do produto" photo={photo} update={setPhoto} />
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
        </div>}
      </div>)}
    </fieldset>
    <fieldset className="option-group"><legend>Acompanhamentos oferecidos</legend>
      {!data.addons.length && <small>Cadastre opções no submenu Acompanhamentos para vinculá-las a este produto.</small>}
      {(product.optionGroups ?? []).map((group, index) => <fieldset className="option-group" key={group.name}>
        <legend>{group.name}</legend>
        {group.extraPrice > 0 && <small>Até {group.includedCount} opções inclusas. Cada opção excedente custa {money(group.extraPrice)}.</small>}
        <div className="form-grid">
          <label>Mínimo<input type="number" name={`group-min-${index}`} min="0" max={group.addonIds.length} step="1" required defaultValue={group.min} /></label>
          <label>Máximo<input type="number" name={`group-max-${index}`} min="1" max={group.addonIds.length} step="1" required defaultValue={group.max} /></label>
        </div>
        {data.addons.filter(addon => group.addonIds.includes(addon.id)).map(addon => <ProductAddonField key={addon.id} addon={addon} checked={product.addonIds?.includes(addon.id)} />)}
      </fieldset>)}
      <details open={!product.optionGroups?.length}><summary>Outros acompanhamentos</summary>
        {data.addons.filter(addon => !product.optionGroups?.some(group => group.addonIds.includes(addon.id)))
          .map(addon => <ProductAddonField key={addon.id} addon={addon} checked={product.addonIds?.includes(addon.id)} />)}
      </details>
    </fieldset>
    <label className="check"><input type="checkbox" name="active" defaultChecked={product.active ?? true} /> Exibir no cardápio e PDV</label>
    <label className="check"><input type="checkbox" name="featured" defaultChecked={product.featured} /> Marcar como destaque</label>
    {error && <p role="alert" className="error">{error}</p>}
    <button className="button primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar produto'}</button>
  </form></Dialog>;
}

function ProductAddonField({ addon, checked }) {
  return <label className="check"><input type="checkbox" name="addon" value={addon.id} defaultChecked={checked} />
    {addon.name} · {money(addon.price)}{!addon.active && ' (desativado)'}</label>;
}

function ProductOptionList({ items, empty, extra = false }) {
  if (!items.length) return <span className="muted">{empty}</span>;
  return <ul className="catalog-option-list">{items.map(item => <li key={item.id}>
    {!extra && (cupVolume(item) || !item.photo) ? <CupSizeIcon volume={cupVolume(item)} /> : item.photo && <ProductPhoto photo={item.photo} />}
    <span><b>{item.name}</b>{item.active === false && <small>Desativado</small>}</span>
    <span className="catalog-option-price">{extra ? '+ ' : ''}{money(item.price)}</span>
  </li>)}</ul>;
}

const managedCollections = [...posCollections, paidAddonCollection];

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
        hiddenPosCollections: managedCollections.filter(name => draft[name] ?? current.hiddenPosCollections.includes(name))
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
    <h1>Coleções</h1>
    <p className="muted">Escolha quais coleções aparecem nas vendas. Favoritos é exclusiva do PDV. Adicionais pagos é exclusiva do Delivery e da sacola.</p>
    <form className="panel pos-collections" onSubmit={save}>
      <fieldset disabled={saving}>
        <legend className="sr-only">Abas da tela de vendas</legend>
        {managedCollections.map(name => {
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
      {feedback === 'success' && <p role="status" className="muted">Coleções salvas.</p>}
    </form>
  </>;
}

function ProductArchiveDialog({ product, close }) {
  const { commitData, flushCloud, tell } = useShop();
  const [saving, setSaving] = useState(false);
  const restoring = Boolean(product.archivedAt);
  const action = restoring ? 'Restaurar produto' : 'Apagar produto';
  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    setSaving(true);
    const archivedAt = restoring ? null : new Date().toISOString();
    const queued = commitData(current => {
      const item = current.products.find(entry => entry.id === product.id);
      if (!item || Boolean(item.archivedAt) !== restoring) return null;
      return { ...current, products: current.products.map(entry => entry === item ? { ...entry, active: false, archivedAt } : entry) };
    }, { optimistic: false });
    if (!queued || !await flushCloud()) {
      if (!queued) tell('A lista de produtos mudou. Confira o estado atual antes de tentar novamente.');
      setSaving(false);
      return;
    }
    close();
    tell(restoring ? 'Produto restaurado como oculto.' : 'Produto apagado do cardápio.');
  }
  return <Dialog title={action} close={close}>
    <form onSubmit={submit}>
      <p>{restoring ? <><strong>{product.name}</strong> voltará como oculto. Edite o produto para colocá-lo à venda novamente.</>
        : <><strong>{product.name}</strong> sairá do Delivery e do PDV. O estoque e os pedidos anteriores serão preservados. Você poderá restaurá-lo no filtro Apagados.</>}</p>
      <div className="row actions">
        <button className="button outline" type="button" onClick={close}>Cancelar</button>
        <button className="button primary" type="submit" disabled={saving}>{saving ? 'Salvando…' : action}</button>
      </div>
    </form>
  </Dialog>;
}

export function MenuAdmin() {
  const { data } = useShop();
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [visibility, setVisibility] = useState('');
  const [editing, setEditing] = useState(null);
  const [supplyId, setSupplyId] = useState(null);
  const [archiving, setArchiving] = useState(null);
  const supply = data.products.find(product => product.id === supplyId);
  const products = data.products.filter(product =>
    (!category || category === product.category)
    && (visibility === 'archived' ? Boolean(product.archivedAt) : !product.archivedAt && (!visibility || product.active === (visibility === 'visible')))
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
      <select aria-label="Visibilidade no cardápio" value={visibility} onChange={event => setVisibility(event.target.value)}><option value="">Todos os produtos</option><option value="visible">Visíveis</option><option value="hidden">Ocultos</option><option value="archived">Apagados</option></select>
    </div>
    {products.length ? <div className="table-wrap" tabIndex={0} role="region" aria-label="Produtos do cardápio"><table className="menu-products-table" role="table">
      <thead role="rowgroup"><tr role="row">{['Produto', 'Preço', 'Tamanhos', 'Acompanhamentos', 'Venda', 'Ações'].map(label => <th key={label} role="columnheader" scope="col">{label}</th>)}</tr></thead>
      <tbody role="rowgroup">{products.map(product => {
        const sizes = product.sizes ?? [];
        const addons = data.addons.filter(addon => product.addonIds?.includes(addon.id));
        const availability = saleAvailability(data, product);
        return <tr key={product.id} role="row">
        <td role="cell"><div className="stock-product"><ProductPhoto photo={product.photo} /><div><b>{product.name}</b>
          <small>{product.sku} · {product.category}</small>
          {!sizes.length && !addons.length && <small className="menu-no-options">Sem tamanhos ou adicionais</small>}
        </div></div></td>
        <td role="cell"><span className="menu-cell-label" aria-hidden="true">Preço de venda</span>
          {startingPrice(product) == null ? 'Sem preço' : `${sizes.length > 1 ? 'Desde ' : ''}${money(startingPrice(product))}`}</td>
        <td role="cell" className={!sizes.length ? 'menu-empty-options' : undefined}><span className="menu-cell-label" aria-hidden="true">Tamanhos dos copos</span><ProductOptionList items={sizes} empty="Sem tamanhos cadastrados" /></td>
        <td role="cell" className={!addons.length ? 'menu-empty-options' : undefined}><span className="menu-cell-label" aria-hidden="true">Acompanhamentos</span><ProductOptionList items={addons} empty="Nenhum vinculado" extra /></td>
        <td role="cell"><span className={availability.stock ? 'badge good' : 'badge warn'}>{product.archivedAt ? 'Apagado' : availability.label}</span></td>
        <td role="cell"><div className="row actions menu-product-actions">
          {product.archivedAt ? <button type="button" className="button outline" aria-label={`Restaurar ${product.name}`} onClick={() => setArchiving(product)}>Restaurar</button> : <>
            <button className="button outline" aria-label={`Editar ${product.name}`} onClick={() => setEditing(product)}><PencilSimple size={17} />Editar</button>
            <button className="button outline" aria-label={`Configurar venda de ${product.name}`} onClick={() => setSupplyId(product.id)}>Disponibilidade</button>
            <button type="button" className="button outline" aria-label={`Apagar ${product.name}`} onClick={() => setArchiving(product)}><Trash size={17} aria-hidden="true" />Apagar</button>
          </>}
        </div></td>
      </tr>;
      })}</tbody>
    </table></div> : <Empty>Nenhum produto encontrado com esses filtros.</Empty>}
    {editing && <ProductEditor product={editing} close={() => setEditing(null)} />}
    {supply && <ProductSupply product={supply} close={() => setSupplyId(null)} />}
    {archiving && <ProductArchiveDialog product={archiving} close={() => setArchiving(null)} />}
  </>;
}
