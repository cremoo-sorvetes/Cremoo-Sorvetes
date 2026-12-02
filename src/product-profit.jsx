import React from 'react';
import { summarizeProductProfit } from './inventory-cost.js';
import { money } from './store';
import { Empty } from './ui';

const columns = ['Produto', 'Unidades vendidas', 'Unidades com custo', 'Receita dos produtos', 'Custo das unidades avaliadas', 'Lucro bruto apurado', 'Lucro médio por unidade'];

export function ProductProfit({ orders }) {
  const rows = summarizeProductProfit(orders);
  return <section className="panel product-profit" aria-labelledby="product-profit-title">
    <h2 id="product-profit-title">Lucro por produto</h2>
    {rows.length ? <>
      <div className="table-wrap"><table aria-labelledby="product-profit-title">
        <thead><tr>{columns.map(column => <th scope="col" key={column}>{column}</th>)}</tr></thead>
        <tbody>{rows.map(row => <tr key={row.key}>
          <th scope="row">{row.name}</th><td>{row.quantity}</td><td>{row.costedQuantity}</td><td>{money(row.revenue)}</td>
          <td>{row.costedQuantity ? money(row.cost) : '—'}</td>
          <td>{row.profit === null ? '—' : money(row.profit)}</td>
          <td><strong>{row.averageProfit === null ? 'Sem custo' : money(row.averageProfit)}</strong></td>
        </tr>)}</tbody>
      </table></div>
      <p className="muted">O lucro usa apenas vendas com custo registrado e desconta os descontos do pedido. Taxas, frete, custos de adicionais e trocas ficam fora deste cálculo.</p>
    </> : <Empty>Nenhuma venda de produto no período.</Empty>}
  </section>;
}
