import React, { useState } from 'react';
import { MagnifyingGlass, Plus } from '@phosphor-icons/react';
import { parseCash } from './cash-closing.js';
import { hasCost, packageUnits, registerIngredientWithdrawal, registerStockEntry, unpackStock } from './inventory-cost.js';
import { ingredientUnits } from './recipe-stock.js';
import { date, exportCsv, money, searchText } from './store';
import { Dialog, Empty, useShop } from './ui';

export function IngredientInventory({ alerts }) {
  const { data, commitData, flushCloud, tell } = useShop();
  const [query, setQuery] = useState('');
  const [dialog, setDialog] = useState(null);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const [entryId, setEntryId] = useState('');
  const [entryFormat, setEntryFormat] = useState('unit');
  const [entryQty, setEntryQty] = useState('');
  const [inputUnit, setInputUnit] = useState('ml');
  const matches = data.ingredients.filter(item => (!alerts || item.stock < item.minimum)
    && searchText(`${item.name} ${item.sku ?? ''}`).includes(searchText(query)));
  const target = data.ingredients.find(item => item.id === entryId);
  const perPackaging = packageUnits(target, entryFormat);
  const movements = data.movements.filter(movement => movement.ingredientId && !movement.storeId);

  function open(type, item) {
    setDialog({ type, item });
    setEntryId(item?.id ?? data.ingredients[0]?.id ?? '');
    setEntryFormat('unit');
    setEntryQty('');
    setInputUnit(item?.unit ?? 'ml');
    setError('');
  }

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const editing = dialog.item;
    let update;
    if (dialog.type === 'entry' || dialog.type === 'withdrawal') {
      update = current => {
        const movement = { ingredientId: entryId, qty: Number(form.get('qty')), note: form.get('note').trim() };
        const result = dialog.type === 'withdrawal'
          ? registerIngredientWithdrawal(current, movement)
          : registerStockEntry(current, { ...movement, format: entryFormat, totalCost: parseCash(form.get('cost')), supplierId: form.get('supplier') });
        if (result.error) setError(result.error);
        return result.data;
      };
    } else {
      const name = form.get('name').trim();
      const sku = form.get('sku').trim().toUpperCase();
      const minimum = Number(form.get('minimum'));
      const unit = editing?.unit ?? form.get('unit');
      if (!name || !ingredientUnits.includes(unit) || !Number.isSafeInteger(minimum) || minimum < 0) {
        return setError('Confira o nome, a unidade e o estoque mínimo.');
      }
      const unitsPerPack = unit === 'un.' && form.get('unitsPerPack') ? Number(form.get('unitsPerPack')) : null;
      const packsPerBox = unit === 'un.' && form.get('packsPerBox') ? Number(form.get('packsPerBox')) : null;
      const fields = { name, sku, minimum, unit, unitsPerPack, packsPerBox };
      if ((unitsPerPack !== null && !packageUnits(fields, 'pack')) || (packsPerBox !== null && !packageUnits(fields, 'box'))) {
        return setError('Informe unidades por saco e, se usar caixas, quantos sacos vêm em cada caixa.');
      }
      update = current => {
        if (sku && current.ingredients.some(item => item.sku === sku && item.id !== editing?.id)) {
          setError('Já existe um insumo com este SKU.');
          return null;
        }
        return { ...current, ingredients: editing
          ? current.ingredients.map(item => item.id === editing.id ? { ...item, ...fields } : item)
          : [...current.ingredients, { ...fields, id: crypto.randomUUID(), stock: 0 }] };
      };
    }
    setError('');
    setSaving(true);
    try {
      if (commitData(update, { optimistic: false })) {
        if (!await flushCloud()) return setError('Não foi possível confirmar a gravação. Tente novamente.');
        tell({ entry: 'Entrada de insumo registrada.', withdrawal: 'Baixa manual registrada.', edit: 'Insumo salvo.' }[dialog.type]);
        setDialog(null);
      }
    } finally { setSaving(false); }
  }

  return <>
    <div className="section-heading">
      <div><h1>{alerts ? 'Alertas de insumos' : 'Estoque de insumos'}</h1>
        <p className="muted">Cadastre os ingredientes e materiais usados nas receitas do cardápio.</p></div>
      <div className="row actions">
        <button className="button primary" onClick={() => open('edit')}><Plus size={18} /> Novo insumo</button>
        <button className="button outline" disabled={!data.ingredients.length} onClick={() => open('entry')}>Entrada de estoque</button>
      </div>
    </div>
    <div className="filter-row">
      <label className="search"><MagnifyingGlass size={20} /><input aria-label="Buscar insumo ou SKU"
        placeholder="Buscar insumo ou SKU" value={query} onChange={event => setQuery(event.target.value)} /></label>
      <button className="button outline" disabled={!matches.length} onClick={() => exportCsv('insumos-mooberry.csv', [
        ['Insumo', 'SKU', 'Unidade', 'Saldo', 'Mínimo', 'Custo por unidade (R$)'],
        ...matches.map(item => [item.name, item.sku, item.unit, item.stock, item.minimum, hasCost(item.unitCost) ? (item.unitCost / 100).toFixed(6) : ''])
      ])}>Exportar relatório</button>
    </div>
    {matches.length ? <div className="table-wrap"><table>
      <thead><tr>{['Insumo', 'SKU', 'Saldo', 'Mínimo', 'Custo médio', 'Status', 'Ações'].map(name => <th key={name} scope="col">{name}</th>)}</tr></thead>
      <tbody>{matches.map(item => {
        const packages = unpackStock(item);
        const breakdown = packages && [
          packages.boxes && `${packages.boxes} ${packages.boxes === 1 ? 'caixa' : 'caixas'}`,
          packages.packs && `${packages.packs} ${packages.packs === 1 ? 'saco' : 'sacos'}`,
          packages.units && `${packages.units} avulsas`
        ].filter(Boolean).join(' + ');
        return <tr key={item.id}>
        <td><b>{item.name}</b></td><td>{item.sku || '—'}</td><td>{item.stock} {item.unit}{breakdown && <small>{breakdown}</small>}</td><td>{item.minimum} {item.unit}</td>
        <td>{hasCost(item.unitCost) ? `${money(item.unitCost * (item.unit === 'un.' ? 1 : 1000))}/${{ ml: 'L', g: 'kg', 'un.': 'un.' }[item.unit]}` : '—'}</td>
        <td><span className={item.stock < item.minimum ? 'badge warn' : 'badge good'}>{item.stock < item.minimum ? 'Estoque baixo' : 'Normal'}</span></td>
        <td><div className="row actions"><button className="button outline" onClick={() => open('edit', item)}>Editar</button>
          <button className="button outline" onClick={() => open('entry', item)}>Entrada</button>
          <button className="button outline" disabled={!item.stock} onClick={() => open('withdrawal', item)}>Baixa manual</button></div></td>
      </tr>;})}</tbody>
    </table></div> : <Empty>{alerts ? 'Nenhum insumo abaixo do mínimo.' : 'Nenhum insumo encontrado.'}</Empty>}
    {!alerts && <section className="panel"><h2>Movimentações de insumos</h2>
      {!movements.length && <Empty>As entradas e baixas de receitas aparecem aqui.</Empty>}
      {movements.slice(0, 8).map(item => <div className="row between total" key={item.id}>
        <div><b>{item.product}</b><small>{item.note} · {date(item.created)}</small>
          {item.packaging && <small>{item.packaging.qty} {item.packaging.format === 'box' ? 'caixa(s)' : 'saco(s)'} de {item.packaging.multiplier} unidades</small>}</div>
        <b>{item.qty > 0 ? '+' : ''}{item.qty} {item.unit}</b>
      </div>)}
    </section>}
    {dialog && <Dialog title={dialog.type === 'entry' ? 'Entrada de insumo' : dialog.type === 'withdrawal' ? 'Baixa manual de insumo' : dialog.item ? 'Editar insumo' : 'Novo insumo'}
      close={() => { if (!saving) setDialog(null); }}>
      <form onSubmit={save}>
        {dialog.type === 'entry' ? <>
          <label>Insumo<select value={entryId} required onChange={event => {
            setEntryId(event.target.value);
            setEntryFormat('unit');
          }}>
            {data.ingredients.map(item => <option value={item.id} key={item.id}>{item.name}</option>)}
          </select></label>
          {packageUnits(target, 'pack') && <label>Formato da entrada<select value={entryFormat} onChange={event => setEntryFormat(event.target.value)}>
            <option value="unit">Unidades avulsas</option>
            <option value="pack">Sacos de {target.unitsPerPack} unidades</option>
            {packageUnits(target, 'box') && <option value="box">Caixas de {target.packsPerBox} sacos</option>}
          </select></label>}
          <div className="form-grid">
            <label>Quantidade recebida ({entryFormat === 'box' ? 'caixas' : entryFormat === 'pack' ? 'sacos' : target?.unit})
              <input name="qty" type="number" min="1" step="1" value={entryQty} onChange={event => setEntryQty(event.target.value)} required /></label>
            <label>Custo total do lote (R$)<input name="cost" inputMode="decimal" placeholder="0,00" required /></label>
          </div>
          {entryFormat !== 'unit' && perPackaging && Number(entryQty) > 0 && <p className="notice" role="status">Entrada de {Number(entryQty) * perPackaging} unidades no estoque.</p>}
          {target?.unit === 'ml' && <small>Exemplo. Para 5 litros, informe 5000 ml.</small>}
          {target?.unit === 'g' && <small>Exemplo. Para 1 quilo, informe 1000 g.</small>}
          <label>Fornecedor<select name="supplier"><option value="">Selecionar (opcional)</option>
            {data.suppliers.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select></label>
          <label>Referência ou observação<input name="note" /></label>
        </> : dialog.type === 'withdrawal' ? <>
          <p>{target?.name} · {target?.stock} {target?.unit} em estoque</p>
          <label>Quantidade da baixa ({target?.unit})<input name="qty" type="number" min="1" max={target?.stock} step="1" required /></label>
          <label>Motivo da baixa<input name="note" required /></label>
        </> : <>
          <label>Nome do insumo<input name="name" required defaultValue={dialog.item?.name} /></label>
          <label>SKU (opcional)<input name="sku" defaultValue={dialog.item?.sku} /></label>
          <div className="form-grid">
            <label>Unidade<select name="unit" value={inputUnit} onChange={event => setInputUnit(event.target.value)} disabled={Boolean(dialog.item)}>
              <option value="ml">Mililitros (ml)</option><option value="g">Gramas (g)</option><option value="un.">Unidades (un.)</option>
            </select></label>
            <label>Estoque mínimo<input name="minimum" type="number" min="0" step="1" defaultValue={dialog.item?.minimum ?? 0} required /></label>
          </div>
          {inputUnit === 'un.' && <fieldset className="option-group"><legend>Embalagem de compra (opcional)</legend>
            <div className="form-grid">
              <label>Unidades por saco<input name="unitsPerPack" type="number" min="1" step="1" defaultValue={dialog.item?.unitsPerPack ?? ''} /></label>
              <label>Sacos por caixa<input name="packsPerBox" type="number" min="1" step="1" defaultValue={dialog.item?.packsPerBox ?? ''} /></label>
            </div>
            <small>Exemplo. Com 50 unidades por saco e 24 sacos por caixa, cada caixa recebida soma 1.200 unidades.</small>
          </fieldset>}
        </>}
        {error && <p role="alert" className="error">{error}</p>}
        <button className="button primary" disabled={saving}>{saving ? 'Salvando…' : { entry: 'Registrar entrada', withdrawal: 'Registrar baixa', edit: 'Salvar insumo' }[dialog.type]}</button>
      </form>
    </Dialog>}
  </>;
}
