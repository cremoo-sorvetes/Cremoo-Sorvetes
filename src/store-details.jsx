import React, { useState } from 'react';
import { Desktop, MapPin, Package, Plus, X } from '@phosphor-icons/react';
import municipalities from './brazilian-municipalities.json';
import { date, money, searchText } from './store';
import { deliveryCityKey } from './store-coverage';
import { parseCash } from './cash-closing';
import { packageUnits } from './inventory-cost';
import { OptionPicker } from './option-picker';
import { Empty } from './ui';

const states = [{ value: 'all', label: 'Todas' }, ...Object.keys(municipalities).map(state => ({ value: state, label: state }))];
const municipalitySearch = value => searchText(value.replace(/[/-]/g, ' ')).replace(/\s+/g, ' ');
const municipalityOptions = Object.entries(municipalities).flatMap(([state, names]) => names.map(city => ({
  city, state, value: deliveryCityKey({ city, state }), label: `${city}/${state}`, search: municipalitySearch(`${city} ${state}`)
}))).sort((a, b) => a.label.localeCompare(b.label, 'pt-BR'));
const quantity = new Intl.NumberFormat('pt-BR');

export function StoreEditor({ store, stores, devices, save, busy }) {
  const [cities, setCities] = useState(store?.cities ?? []);
  const [state, setState] = useState('all');
  const [query, setQuery] = useState('');
  const [city, setCity] = useState('');
  const assigned = new Set([...cities, ...stores.filter(item => item.id !== store?.id).flatMap(item => item.cities)].map(deliveryCityKey));
  const term = municipalitySearch(query);
  const found = municipalityOptions.filter(option => (state === 'all' || option.state === state)
    && option.search.includes(term) && !assigned.has(option.value)).slice(0, 30);
  const selected = found.find(option => option.value === city);

  return <form onSubmit={event => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    void save({ action: 'store-save', id: store?.id, name: fields.get('name'), pointId: fields.get('point'),
      cities, terminals: fields.getAll('terminals') }, 'Loja atualizada.');
  }}>
    <label>Nome da loja<input name="name" defaultValue={store?.name} maxLength={80} required /></label>
    <fieldset className="store-terminal-list">
      <legend>Cidades atendidas</legend>
      <div className="store-city-search">
        <OptionPicker label="UF" value={state} options={states} onChange={value => { setState(value); setCity(''); }} />
        <label>Buscar município<input value={query} onChange={event => { setQuery(event.target.value); setCity(''); }} /></label>
      </div>
      <div className="store-city-choice">
        <OptionPicker label="Município" value={selected?.value ?? ''} options={[
          { value: '', label: found.length ? 'Selecione um município' : 'Nenhum município disponível' },
          ...found
        ]} onChange={setCity} />
        <button className="button outline" type="button" disabled={!selected || cities.length >= 40 || busy} onClick={() => {
          setCities(previous => [...previous, { city: selected.city, state: selected.state }]);
          setCity('');
          setQuery('');
        }}><Plus size={17} /> Incluir</button>
      </div>
      {!!cities.length && <ul className="stores-city-tags">{cities.map(entry => <li key={deliveryCityKey(entry)}>
        {entry.city}/{entry.state}<button className="store-city-remove" type="button" aria-label={`Remover ${entry.city}/${entry.state}`}
          onClick={() => setCities(previous => previous.filter(item => item !== entry))}><X size={15} /></button>
      </li>)}</ul>}
    </fieldset>
    <label>ID da Point da loja<input name="point" defaultValue={store?.pointId} maxLength={100} />
      <small>Preencha se a loja cobrar pela Point integrada.</small></label>
    <fieldset className="store-terminal-list"><legend>Computadores desta loja</legend>
      {!devices.length && <small>Os computadores aparecem após o primeiro login no PDV.</small>}
      {devices.filter(device => !stores.some(item => item.id !== store?.id && item.terminals.includes(device.id)))
        .map(device => <label className="check" key={device.id}>
          <input type="checkbox" name="terminals" value={device.id} defaultChecked={store?.terminals.includes(device.id)} />{device.label}
        </label>)}
    </fieldset>
    <button className="button primary" disabled={busy || !cities.length}>Salvar loja</button>
  </form>;
}

function StockTable({ rows, edit }) {
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const filtered = rows.filter(item => searchText(item.name).includes(searchText(query))
    && (filter === 'all' || filter === 'low' && lowStock(item) || filter === 'present' && item.stock > 0));
  return <>
    <div className="store-stock-filters">
      <label>Buscar mercadoria<input value={query} onChange={event => setQuery(event.target.value)} /></label>
      <OptionPicker label="Saldo" value={filter} onChange={setFilter} options={[
        { value: 'all', label: 'Todos os itens' }, { value: 'present', label: 'Em estoque' }, { value: 'low', label: 'Reposição' }
      ]} />
    </div>
    {!filtered.length ? <Empty>Nenhuma mercadoria neste filtro.</Empty> : <div className="table-wrap"><table>
      <thead><tr>{['Mercadoria', 'Saldo', 'Mínimo', 'Custo médio', 'Ações'].map(label => <th key={label}>{label}</th>)}</tr></thead>
      <tbody>{filtered.map(item => <tr key={item.kind + ':' + item.id}>
        <td><strong>{item.name}</strong><small>{item.kind === 'ingredients' ? 'Insumo' : 'Item pronto'}</small></td>
        <td>{quantity.format(item.stock)} {item.unit}{lowStock(item) && <small className="error">{item.stock > 0 ? 'Estoque baixo' : item.stock < 0 ? 'Saldo a repor' : 'Sem saldo'}</small>}</td>
        <td>{quantity.format(item.minimum)} {item.unit}</td>
        <td>{item.unitCost == null ? '—' : money(item.unitCost)}</td>
        <td><button className="button outline" type="button" aria-label={`Ajustar estoque de ${item.name}`} onClick={() => edit(item)}>Ajustar</button></td>
      </tr>)}</tbody>
    </table></div>}
  </>;
}

export const lowStock = item => item.tracked && item.stock <= item.minimum;
const closingDifference = item => item.counted - item.expected;
const cashVariation = difference => difference < 0 ? `Falta de ${money(-difference)}` : difference > 0
  ? `Sobra de ${money(difference)}` : 'Sem diferença';

export function StoreOverview({ store, devices, deviceRow, open }) {
  const low = store.inventory.filter(lowStock);
  const latest = store.closing[0];
  return <section className="panel stores-panel store-overview" aria-label={store.name}>
    <header>
      <div><h2>{store.name}</h2><span className={store.deliveryOpen ? 'badge good' : 'badge warn'}>{store.deliveryOpen ? 'Delivery aberto' : 'Delivery fechado'}</span></div>
      <button className="button outline" type="button" onClick={() => open({ type: 'store', store })}>Editar loja</button>
    </header>
    <p className="store-cities"><MapPin size={18} aria-hidden="true" />{store.cities.map(({ city, state }) => `${city}/${state}`).join(' · ')}</p>
    <dl className="stores-metrics">
      <div><dt>Vendas de hoje</dt><dd>{money(store.sales)}</dd><small>{store.salesCount} pedidos pagos</small></div>
      <div><dt>Caixa {store.shift ? 'aberto' : 'fechado'}</dt><dd>{store.shift ? money(store.expected) : latest ? money(latest.counted) : '—'}</dd>
        <small>{store.shift ? `Saldo esperado · ${store.shift.operator} · ${date(store.shift.created)}` : latest ? `Contado em ${date(latest.closed)}` : 'Sem fechamento registrado'}</small></div>
      <div><dt>Último fechamento</dt><dd>{latest ? cashVariation(closingDifference(latest)) : '—'}</dd>
        <small>Sobras do mês {money(store.month.cashOver)} · Faltas {money(store.month.cashShort)}</small></div>
    </dl>
    <div className="store-section">
      <h3><Desktop size={19} aria-hidden="true" /> Computadores</h3>
      {devices.length ? <ul className="stores-list">{devices.map(deviceRow)}</ul> : <Empty>Nenhum computador vinculado a esta loja.</Empty>}
    </div>
    <div className="store-section">
      <h3><Package size={19} aria-hidden="true" /> Estoque da loja</h3>
      {!!low.length && <p className="notice"><strong>{low.length} {low.length === 1 ? 'item precisa' : 'itens precisam'} de reposição.</strong>{' '}
        {low.slice(0, 6).map(item => `${item.name} (${quantity.format(item.stock)} ${item.unit})`).join(' · ')}
        {low.length > 6 && ` · e mais ${low.length - 6}`}</p>}
      {!store.inventory.some(item => item.tracked) && <p className="muted">Registre as entradas desta loja para acompanhar seus saldos.</p>}
      <details className="store-details"><summary>Consultar mercadorias e saldos</summary>
        <StockTable rows={store.inventory} edit={item => open({ type: 'stock', store, item })} />
      </details>
    </div>
    <div className="store-operation-grid">
      <details className="store-details"><summary>Movimentações de hoje <span className="badge">{store.activity.length}</span></summary>
        {store.activity.length ? <ul className="stores-list">{store.activity.map(item => <li key={item.id}>
          <div><strong>{item.label}</strong><small>{date(item.created)}{item.detail && ` · ${item.detail}`}</small></div>
          {item.amount != null ? <b>{money(item.amount)}</b> : item.quantity != null && <b>{item.quantity > 0 ? '+' : ''}{quantity.format(item.quantity)} {item.unit}</b>}
        </li>)}</ul> : <Empty>Nenhuma movimentação registrada hoje.</Empty>}
      </details>
      <details className="store-details"><summary>Histórico de fechamentos</summary>
        {store.closing.length ? <ul className="stores-list">{store.closing.map(item => <li key={item.id}>
          <div><strong>{date(item.closed)}</strong><small>{item.closedBy?.operator ?? item.operator}</small>
            <small>Esperado {money(item.expected)} · Contado {money(item.counted)}</small></div>
          <span className={closingDifference(item) ? 'badge warn' : 'badge good'}>{cashVariation(closingDifference(item))}</span>
        </li>)}</ul> : <Empty>Nenhum fechamento registrado.</Empty>}
      </details>
    </div>
  </section>;
}

const stockOperations = [
  { value: 'receive', label: 'Entrada de estoque' }, { value: 'transfer', label: 'Transferir do estoque geral' },
  { value: 'withdraw', label: 'Baixa manual' }, { value: 'minimum', label: 'Definir mínimo' }
];
const formats = [['unit', 'Unidades'], ['pack', 'Pacotes'], ['box', 'Caixas']];

export function StoreStockForm({ store, item, busy, save }) {
  const [operation, setOperation] = useState('receive');
  const [format, setFormat] = useState('unit');
  const [validation, setValidation] = useState('');
  return <form onSubmit={event => {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const totalCost = operation === 'receive' ? parseCash(fields.get('cost')) : undefined;
    if (operation === 'receive' && totalCost === null) return setValidation('Informe um custo válido em reais.');
    setValidation('');
    void save({ action: 'store-stock', storeId: store.id, kind: item.kind, id: item.id, operation,
      qty: Number(fields.get('qty')), format, totalCost, note: fields.get('note') }, 'Estoque da loja atualizado.');
  }}>
    <p className="muted">{store.name} · {quantity.format(item.stock)} {item.unit} em estoque</p>
    <OptionPicker label="Operação" value={operation} onChange={setOperation} options={stockOperations} />
    {operation === 'receive' && item.unit === 'un.' && packageUnits(item, 'pack') && <OptionPicker label="Formato" value={format}
      onChange={setFormat} options={formats.filter(([value]) => packageUnits(item, value)).map(([value, label]) => ({ value, label }))} />}
    <label>{operation === 'minimum' ? `Mínimo em ${item.unit}` : operation === 'transfer' ? `Quantidade em ${item.unit}` : 'Quantidade'}
      <input key={operation} name="qty" type="number" min={operation === 'minimum' ? 0 : 1} step="1"
        defaultValue={operation === 'minimum' ? item.minimum : undefined} required /></label>
    {operation === 'receive' && <label>Custo total em reais<input name="cost" inputMode="decimal" placeholder="0,00" required /></label>}
    {['receive', 'withdraw'].includes(operation) && <label>{operation === 'withdraw' ? 'Motivo da baixa' : 'Observação'}
      <input name="note" maxLength={180} required={operation === 'withdraw'} /></label>}
    {validation && <p className="error" role="alert">{validation}</p>}
    <button className="button primary" disabled={busy}>{operation === 'minimum' ? 'Salvar mínimo' : 'Salvar movimentação'}</button>
  </form>;
}
