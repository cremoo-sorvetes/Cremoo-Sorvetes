import React, { useState } from 'react';
import { OptionPicker } from './option-picker';
import { money, searchText } from './store';
import { lowStock } from './store-inventory';
import { Empty } from './ui';

const quantity = new Intl.NumberFormat('pt-BR');

export function StoreStockTable({ rows, edit }) {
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
      <thead><tr><th scope="col">Mercadoria</th><th scope="col">Saldo</th><th scope="col">Mínimo</th>
        {edit && <><th scope="col">Custo médio</th><th scope="col">Ações</th></>}</tr></thead>
      <tbody>{filtered.map(item => <tr key={item.kind + ':' + item.id}>
        <td><strong>{item.name}</strong><small>{item.kind === 'ingredients' ? 'Insumo' : 'Item pronto'}</small></td>
        <td>{quantity.format(item.stock)} {item.unit}
          {lowStock(item) && <small className="error">{item.stock > 0 ? 'Estoque baixo' : item.stock < 0 ? 'Saldo a repor' : 'Sem saldo'}</small>}
          {!edit && !item.tracked && <small>Sem entrada registrada</small>}
        </td>
        <td>{quantity.format(item.minimum)} {item.unit}</td>
        {edit && <>
          <td>{item.unitCost == null ? '—' : money(item.unitCost)}</td>
          <td><button className="button outline" type="button" aria-label={`Ajustar estoque de ${item.name}`} onClick={() => edit(item)}>Ajustar</button></td>
        </>}
      </tr>)}</tbody>
    </table></div>}
  </>;
}
