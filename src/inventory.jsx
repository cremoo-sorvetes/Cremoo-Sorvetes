import React, { useState } from 'react';
import { GatewaySettings } from './cash-gateway';
import { FiscalSettings } from './fiscal-settings';
import { MagnifyingGlass, PencilSimple, Plus } from '@phosphor-icons/react';
import { categories, date, exportCsv, money, searchText } from './store';
import { parseCash } from './cash-closing.js';
import { hasCost, productStockMode, registerStockEntry } from './inventory-cost.js';
import { Dialog, Empty, href, ProductPhoto, useShop } from './ui';
import { IngredientInventory } from './ingredient-inventory';

export function Inventory({ alerts = false }) {
  const [units, setUnits] = useState(false);
  return <>
    <div className="chips" role="group" aria-label="Tipo de estoque">
      <button type="button" aria-pressed={!units} onClick={() => setUnits(false)}>Insumos</button>
      <button type="button" aria-pressed={units} onClick={() => setUnits(true)}>Itens prontos</button>
      <a className="button outline" href={href(alerts ? 'inventory' : 'alerts')}>{alerts ? 'Ver estoque completo' : 'Alertas'}</a>
    </div>
    {units ? <UnitInventory alerts={alerts} /> : <IngredientInventory alerts={alerts} />}
  </>;
}

function UnitInventory({ alerts }) {
  const { data, setData, commitData, tell } = useShop();
  const stockedProducts = data.products.filter(product => productStockMode(product) === 'unit');
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState('');
  const [status, setStatus] = useState(alerts ? 'low' : '');
  const [page, setPage] = useState(1);
  const [modal, setModal] = useState(null);
  const [error, setError] = useState('');
  const [entryProductId, setEntryProductId] = useState('');
  const [entryQty, setEntryQty] = useState('');
  const [entryCost, setEntryCost] = useState('');
  const products = stockedProducts.filter(product => (!category || product.category === category)
    && (!status || (status === 'low' ? product.stock < product.minimum : status === 'normal' ? product.stock >= product.minimum : !product.active))
    && searchText(product.name + ' ' + product.sku).includes(searchText(query)));
  const pageCount = Math.max(1, Math.ceil(products.length / 8));
  const currentPage = Math.min(page, pageCount);
  const start = (currentPage - 1) * 8;
  const open = (type, product) => {
    setError('');
    setModal({ type, product });
    if (type === 'stock') {
      setEntryProductId(product?.id ?? stockedProducts[0]?.id ?? '');
      setEntryQty('');
      setEntryCost('');
    }
  };
  const close = () => setModal(null);
  const edited = modal?.product;
  const entryProduct = data.products.find(item => item.id === entryProductId);
  const parsedEntryCost = parseCash(entryCost);
  const previewCost = parsedEntryCost !== null && Number.isSafeInteger(Number(entryQty)) && Number(entryQty) > 0 ? parsedEntryCost / Number(entryQty) : null;
  function updateMinimum(event) {
    event.preventDefault();
    const minimum = Number(new FormData(event.currentTarget).get('minimum'));
    setData(current => ({
      ...current, products: current.products.map(item => item.id === edited.id ? { ...item, minimum } : item)
    }));
    close();
    tell('Estoque mínimo atualizado.');
  }
  function addStock(event) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    let result;
    const saved = commitData(current => {
      result = registerStockEntry(current, { productId: entryProductId, qty: Number(entryQty), totalCost: parsedEntryCost,
        supplierId: values.get('supplier'), note: values.get('note').trim() });
      return result.data;
    });
    if (!saved) return setError(result?.error ?? 'Não foi possível salvar a entrada.');
    close();
    tell('Entrada registrada.');
  }
  function valueExistingStock(event) {
    event.preventDefault();
    const cost = parseCash(new FormData(event.currentTarget).get('cost'));
    if (cost === null) return setError('Informe um custo unitário válido.');
    const saved = commitData(current => {
      const product = current.products.find(item => item.id === edited.id);
      if (!product || product.stock <= 0 || hasCost(product.unitCost)) return null;
      return { ...current, products: current.products.map(item => item === product ? { ...item, unitCost: cost } : item) };
    });
    if (!saved) return setError('Não foi possível salvar o custo do saldo atual.');
    close();
    tell('Custo do saldo atual registrado.');
  }
  return <>
    <div className="stock-overview"><div>
    <h1>{alerts ? 'Alertas de itens prontos' : 'Estoque de itens prontos'}</h1>
    <div className="filter-row">
      <label className="search"><MagnifyingGlass /><input aria-label="Buscar por produto ou SKU" placeholder="Produto ou SKU" value={query} onChange={event => { setQuery(event.target.value); setPage(1); }} /></label>
      <label><span className="sr-only">Categoria</span><select value={category} onChange={event => { setCategory(event.target.value); setPage(1); }}><option value="">Todas as categorias</option>{categories.map(name => <option key={name}>{name}</option>)}</select></label>
      <label><span className="sr-only">Status</span><select value={status} onChange={event => { setStatus(event.target.value); setPage(1); }}><option value="">Todos os status</option><option value="low">Estoque baixo</option><option value="normal">Estoque normal</option><option value="inactive">Fora do cardápio</option></select></label>
    </div>
    <div className="metrics">{[['Total de produtos', stockedProducts.length], ['Unidades em estoque', stockedProducts.reduce((sum, item) => sum + item.stock, 0)], ['Alertas ativos', stockedProducts.filter(item => item.stock < item.minimum).length]].map(([label, value]) => <article className="panel" key={label}><span>{label}</span><strong>{value}</strong></article>)}</div>
    </div><div className="stock-actions">{alerts ? <a className="button outline" href={href('inventory')}>Ver estoque completo</a> : <>
      <button className="button primary" disabled={!stockedProducts.length} onClick={() => open('stock')}><Plus size={19} /> Entrada de Estoque</button>
      <a className="button outline" href={href('alerts')}>Alertas de Estoque</a>
    </>}
    <button className="button outline" onClick={() => exportCsv('estoque-cremoo.csv', [['Produto', 'SKU', 'Categoria', 'Estoque', 'Mínimo', 'Custo médio unitário (R$)'], ...products.map(item => [item.name, item.sku, item.category, item.stock, item.minimum, hasCost(item.unitCost) ? (item.unitCost / 100).toFixed(2).replace('.', ',') : ''])])}>Exportar Relatório</button></div></div>
    {!products.length ? <Empty>Nenhum produto para os filtros selecionados.</Empty> : <div className="table-wrap"><table>
      <thead><tr>{['Produto', 'SKU', 'Categoria', 'Qtd. atual', 'Qtd. mínima', 'Custo médio unitário', 'Status', 'Ações'].map(label => <th key={label} scope="col">{label}</th>)}</tr></thead>
      <tbody>{products.slice(start, start + 8).map(item => <tr key={item.id}>
        <td><div className="stock-product"><ProductPhoto photo={item.photo} /><span><b>{item.name}</b>{!item.active && <small>Fora do cardápio</small>}</span></div></td>
        <td>{item.sku}</td><td>{item.category}</td><td>{item.stock}</td><td>{item.minimum}</td>
        <td>{hasCost(item.unitCost) ? money(item.unitCost) : item.stock > 0 && !alerts
          ? <button className="button outline" onClick={() => open('value', item)}>Cadastrar custo</button> : '—'}</td>
        <td><span className={item.stock < item.minimum ? 'badge warn' : 'badge good'}>{item.stock < item.minimum ? 'Estoque baixo' : 'Normal'}</span></td>
        <td><div className="row stock-row-actions">
          <button className="button" aria-label={`Definir estoque mínimo de ${item.name}`} onClick={() => open('minimum', item)}><PencilSimple size={17} />Mínimo</button>
          <button className="button" aria-label={`Entrada de ${item.name}`} onClick={() => open('stock', item)}><Plus size={17} />Entrada</button>
        </div></td>
      </tr>)}</tbody></table>
      <div className="row between pagination"><span>{start + 1}–{Math.min(start + 8, products.length)} de {products.length}</span><div className="row"><button className="button outline" disabled={currentPage === 1} onClick={() => setPage(currentPage - 1)}>Anterior</button><button className="button outline" disabled={currentPage === pageCount} onClick={() => setPage(currentPage + 1)}>Próxima</button></div></div></div>}
    {!alerts && <section className="panel"><h2>Movimentações recentes</h2>{!data.movements.length && <Empty>As entradas e saídas registradas aparecem aqui.</Empty>}
      {data.movements.filter(item => !item.ingredientId).slice(0, 8).map(item => <div className="row between total" key={item.id}><div><b>{item.product}</b><small>{item.note} · {date(item.created)}</small>
        {hasCost(item.totalCost) && <small>{money(item.totalCost)} no lote · {money(item.unitCost)}/un.</small>}</div><b>{item.qty > 0 ? '+' : ''}{item.qty} un.</b></div>)}</section>}
    {modal?.type === 'minimum' && <Dialog title="Definir estoque mínimo" close={close}><form onSubmit={updateMinimum}>
      <p>{edited.name} · {edited.stock} un. em estoque</p>
      <label>Estoque mínimo<input name="minimum" type="number" min="0" defaultValue={edited.minimum} required /></label>
      <button className="button primary">Salvar mínimo</button>
    </form></Dialog>}
    {modal?.type === 'value' && <Dialog title="Custo do saldo atual" close={close}><form onSubmit={valueExistingStock}>
      <p>{edited.name} · {edited.stock} un. em estoque</p>
      <label>Custo por unidade (R$)<input name="cost" inputMode="decimal" pattern="[0-9]{1,8}([,.][0-9]{1,2})?" placeholder="0,00" required /></label>
      {error && <p role="alert" className="error">{error}</p>}<button className="button primary">Salvar custo</button>
    </form></Dialog>}
    {modal?.type === 'stock' && <Dialog title="Entrada de estoque" close={close}><form onSubmit={addStock}>
      <label>Produto<select value={entryProductId} onChange={event => setEntryProductId(event.target.value)} required>{stockedProducts.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}</select></label>
      <div className="form-grid">
        <label>Quantidade recebida<input type="number" min="1" step="1" value={entryQty} onChange={event => setEntryQty(event.target.value)} required /></label>
        <label>Custo total do lote (R$)<input inputMode="decimal" pattern="[0-9]{1,8}([,.][0-9]{1,2})?" value={entryCost} onChange={event => setEntryCost(event.target.value)} placeholder="0,00" required /></label>
      </div>
      <div className="row between total" aria-live="polite"><span>Custo por unidade do lote</span><strong>{previewCost === null ? '—' : money(previewCost)}</strong></div>
      {entryProduct?.stock > 0 && !hasCost(entryProduct.unitCost) && <p className="notice">O saldo atual ainda está sem custo. Esta entrada usará o custo do lote como referência para esse saldo.</p>}
      <label>Fornecedor<select name="supplier"><option value="">Selecionar (opcional)</option>{data.suppliers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}</select></label>
      <label>Referência ou observação<input name="note" /></label>
      {error && <p role="alert" className="error">{error}</p>}<button className="button primary">Registrar entrada</button>
    </form></Dialog>}
  </>;
}

export function Suppliers() {
  const { data, setData, tell } = useShop();
  const [selected, setSelected] = useState(null);
  const edited = selected === 'new' ? null : selected;
  return <><div className="section-heading"><h1>Fornecedores</h1><button className="button primary" onClick={() => setSelected('new')}><Plus size={19} /> Novo fornecedor</button></div>
    {!data.suppliers.length && <Empty>Cadastre fornecedores para identificá-los nas entradas de estoque.</Empty>}
    <div className="order-list">{data.suppliers.map(item => <article className="panel" key={item.id}><div className="row between"><h2>{item.name}</h2><button className="button outline" onClick={() => setSelected(item)}>Editar</button></div><p>{[item.contact, item.phone, item.email].filter(Boolean).join(' · ')}</p><p>{item.notes}</p></article>)}</div>
    {selected && <Dialog title={edited ? 'Editar fornecedor' : 'Novo fornecedor'} close={() => setSelected(null)}><form onSubmit={event => {
      event.preventDefault();
      const fields = Object.fromEntries([...new FormData(event.currentTarget)].map(([key, value]) => [key, value.trim()]));
      if (!fields.name) return tell('Informe o nome do fornecedor.');
      const supplier = { ...fields, id: edited?.id ?? crypto.randomUUID() };
      setData(current => ({ ...current, suppliers: edited ? current.suppliers.map(item => item.id === edited.id ? supplier : item) : [...current.suppliers, supplier] }));
      setSelected(null);
      tell('Fornecedor salvo.');
    }}><label>Nome ou razão social<input name="name" defaultValue={edited?.name} required /></label>
      <label>Responsável pelo contato<input name="contact" defaultValue={edited?.contact} /></label>
      <div className="form-grid"><label>Telefone<input name="phone" type="tel" defaultValue={edited?.phone} /></label><label>E-mail<input name="email" type="email" defaultValue={edited?.email} /></label></div>
      <label>Observações<textarea name="notes" defaultValue={edited?.notes} /></label><button className="button primary">Salvar fornecedor</button></form></Dialog>}
  </>;
}

export function Settings() {
  const { data, setData, tell } = useShop();
  return <><h1>Configurações da loja</h1><section className="panel settings"><form onSubmit={event => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const settings = { name: fields.get('name').trim(), unit: fields.get('unit').trim(), operator: fields.get('operator').trim(), fee: Math.round(Number(fields.get('fee')) * 100) };
    if (!settings.name || !settings.unit || !settings.operator) return tell('Preencha os dados da loja e do operador.');
    setData(current => ({ ...current, settings }));
    tell('Configurações salvas.');
  }}><label>Nome da loja<input name="name" defaultValue={data.settings.name} required /></label>
    <label>Unidade<input name="unit" defaultValue={data.settings.unit} required /></label>
    <label>Operador do caixa<input name="operator" defaultValue={data.settings.operator} required /></label>
    <label>Taxa de entrega em reais<input name="fee" type="number" min="0" step="0.01" required defaultValue={data.settings.fee / 100} />
      <small>Valor cobrado no delivery e repassado ao entregador vinculado quando a entrega for concluída.</small>
    </label>
    <button className="button primary">Salvar configurações</button></form></section><GatewaySettings /><FiscalSettings /></>;
}
