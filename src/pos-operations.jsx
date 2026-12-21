import React, { useRef, useState } from 'react';
import { salesDay } from './daily-sales.js';
import { canRestockExchange, cashBalance, exchangeableLines, registerExchange, registerWithdrawal } from './pos-operations.js';
import { availableStock } from './recipe-stock.js';
import { ProductSelection } from './product-options';
import { cartKeyFor, date, hasProductOptions, methods, money, posCartLines, posProducts, searchText, startingPrice } from './store';
import { Dialog, Empty, href, ItemChoices, useShop } from './ui';
import { cloudRequest } from './cloud-client';
import { AppearanceButton } from './appearance-controls';

export function DeliveryControl() {
  const { data, operator, deliveryOpen, reload, tell } = useShop();
  const storeId = data.settings.storeId;
  const [shown, setShown] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const savingLock = useRef(false);

  async function update(event) {
    event.preventDefault();
    if (savingLock.current || deliveryOpen === null || operator && !storeId) return;
    savingLock.current = true;
    setSaving(true);
    setError('');
    try {
      const { open } = await cloudRequest('/api/shop', { action: 'delivery-availability', open: !deliveryOpen, storeId });
      await reload({ afterCurrent: true });
      setShown(false);
      tell(open ? 'Recebimento de pedidos aberto no delivery.' : 'Recebimento de pedidos fechado no delivery.');
    } catch (failure) {
      setError(failure.message);
    } finally {
      savingLock.current = false;
      setSaving(false);
    }
  }

  return <>
    <AppearanceButton className="button outline" aria-haspopup="dialog" disabled={deliveryOpen === null || operator && !storeId}
      onClick={() => { setError(''); setShown(true); }}>
      <img src="/mooberry-32.png" width="20" height="20" alt="" />
      {operator && !storeId ? 'Delivery sem loja' : deliveryOpen === null ? 'Delivery' : deliveryOpen ? 'Delivery aberto' : 'Delivery fechado'}
    </AppearanceButton>
    {shown && <Dialog title="Recebimento de delivery" close={() => setShown(false)}>
      <form onSubmit={update}>
        {operator && <p>{data.settings.unit} · {data.settings.deliveryCities.map(({ city, state }) => city + '/' + state).join(' · ')}</p>}
        <p>{operator ? deliveryOpen ? 'Novos pedidos ficarão pausados nessas cidades. Os pedidos já feitos continuarão disponíveis.'
          : 'As cidades desta loja voltarão a receber pedidos.' : deliveryOpen
          ? 'Ao fechar, o app deixará de aceitar novos pedidos. Os pedidos já feitos continuarão disponíveis.'
          : 'Ao abrir, o cardápio será liberado e o app voltará a receber pedidos.'}</p>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button primary" disabled={saving || deliveryOpen === null}>
          {saving ? 'Salvando…' : deliveryOpen ? 'Fechar recebimento' : 'Abrir recebimento'}
        </button>
      </form>
    </Dialog>}
  </>;
}

export function CashWithdrawal({ close }) {
  const { data, setData, tell, operator, runTerminalOperation } = useShop();
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const { expected } = cashBalance(data);
  async function submit(event) {
    event.preventDefault();
    if (saving) return;
    const values = new FormData(event.currentTarget);
    const fields = { amount: Math.round(Number(values.get('amount')) * 100), reason: values.get('reason') };
    setSaving(true);
    try {
      const result = operator ? await runTerminalOperation('withdrawal', fields) : registerWithdrawal(data, fields);
      if (result.error) return setError(result.error);
      if (!operator) setData(result.data);
      close();
      tell(`Sangria de ${money(result.operation.amount)} registrada.`);
    } catch (failure) { setError(failure.message); }
    finally { setSaving(false); }
  }
  return <Dialog title="Sangria de caixa" close={close}>
    {!data.shift ? <p className="notice">Abra o caixa para registrar a retirada. <a href={href('cash')}>Ir para Caixa</a></p> : <>
    <div className="row between total"><span>Dinheiro disponível</span><strong>{money(expected)}</strong></div>
    {expected <= 0 && <p className="notice">O caixa está sem saldo disponível para retirada.</p>}
    <form onSubmit={submit}>
      <label>Valor da retirada em reais<input name="amount" type="number" min="0.01" max={Math.max(expected, 0) / 100} step="0.01" autoFocus required /></label>
      <label>Motivo da retirada<textarea name="reason" required maxLength={180} /></label>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary" disabled={expected <= 0 || saving}>Confirmar sangria</button>
    </form>
    </>}
  </Dialog>;
}

const couponPattern = /^(?:cupom\s*)?#?\s*(\d+)$/i;

function findCoupons(orders, query, now) {
  const sales = orders.filter(order => order.channel === 'PDV' && order.status === 'Concluído');
  const code = query.trim().match(couponPattern);
  if (code) return sales.filter(order => order.id === Number(code[1]));
  const today = salesDay.format(now);
  const search = searchText(query);
  return sales.filter(order => {
    const created = new Date(order.created);
    return Number.isFinite(created.getTime()) && salesDay.format(created) === today
      && searchText(`${order.customerName ?? ''} ${order.items.map(item => item.name).join(' ')}`).includes(search);
  });
}

export function ProductExchange({ close }) {
  const { data, setData, tell, operator, runTerminalOperation } = useShop();
  const [query, setQuery] = useState('');
  const [productQuery, setProductQuery] = useState('');
  const [orderId, setOrderId] = useState(null);
  const [lineIndex, setLineIndex] = useState(null);
  const [customizing, setCustomizing] = useState(null);
  const [replacementKey, setReplacementKey] = useState('');
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const posOrders = operator ? data.orders : data.orders.filter(item => !item.storeId);
  const order = posOrders.find(item => item.id === orderId);
  const lines = order ? exchangeableLines(data, order) : [];
  const line = lines.find(item => item.index === lineIndex);
  const [replacement] = replacementKey ? posCartLines(data, { [replacementKey]: 1 }) : [];
  const amount = replacement && line ? replacement.price - line.credit : 0;
  const availableCash = cashBalance(data).expected;
  const coupons = order ? [] : findCoupons(posOrders, query, new Date());
  const replacementProducts = line && !replacement ? posProducts(data).filter(product =>
    product.active && (operator || availableStock(data, product) > 0) && searchText(`${product.name} ${product.sku ?? ''}`).includes(searchText(productQuery))
  ) : [];

  function resetReplacement() {
    setReplacementKey('');
    setError('');
  }

  function chooseReplacement(key) {
    setReplacementKey(key);
    setCustomizing(null);
    setError('');
  }

  function chooseProduct(product) {
    if (hasProductOptions(product, data.addons)) setCustomizing(product.id);
    else chooseReplacement(cartKeyFor(product.id));
  }

  async function confirm(event) {
    event.preventDefault();
    if (saving) return;
    const form = new FormData(event.currentTarget);
    const fields = {
      orderId, lineIndex, replacementKey, method: form.get('method'), restock: form.has('restock')
    };
    setSaving(true);
    try {
      const result = operator ? await runTerminalOperation('exchange', fields) : registerExchange(data, fields);
      if (result.error) return setError(result.error);
      if (!operator) setData(result.data);
      close();
      tell(result.operation.amount < 0 ? `Troca registrada. Entregue ${money(-result.operation.amount)} de troco.` : 'Troca registrada.');
    } catch (failure) { setError(failure.message); }
    finally { setSaving(false); }
  }

  const customizingProduct = data.products.find(product => product.id === customizing);
  if (customizingProduct && data.shift) return <ProductSelection product={customizingProduct} onChoose={chooseReplacement} close={() => setCustomizing(null)} />;

  return <Dialog title="Troca de produto" close={close}>
    {!data.shift ? <p className="notice">Abra o caixa para registrar a troca. <a href={href('cash')}>Ir para Caixa</a></p> : !order ? <>
      <label>Buscar cupom ou venda de hoje
        <input type="search" autoFocus value={query} onChange={event => setQuery(event.target.value)} placeholder="Número do cupom, cliente ou produto" />
      </label>
      <h3 className="pos-operation-heading">{couponPattern.test(query.trim()) ? 'Resultado do cupom' : 'Vendas do PDV de hoje'}</h3>
      <div className="pos-operation-list">{coupons.map(sale => <button type="button" className="button outline" key={sale.id} onClick={() => {
        setOrderId(sale.id);
        setLineIndex(null);
        resetReplacement();
      }}><span><b>Cupom #{sale.id}</b><small>{date(sale.created)}{sale.customerName ? ` · ${sale.customerName}` : ''}</small></span><b>{money(sale.total)}</b></button>)}</div>
      {!coupons.length && <Empty>Nenhuma venda do PDV encontrada para essa busca.</Empty>}
    </> : <>
      <div className="row between pos-operation-heading">
        <strong>Cupom #{order.id}</strong>
        <button type="button" className="button outline" onClick={() => { setOrderId(null); setLineIndex(null); resetReplacement(); }}>Outro cupom</button>
      </div>
      {!line ? <>
        <h3>Escolha o item devolvido</h3>
        <div className="pos-operation-list">{lines.map(({ item, index, remaining, credit }) => <button type="button" className="button outline" key={index} disabled={!remaining} onClick={() => {
          setLineIndex(index);
          setProductQuery('');
          resetReplacement();
        }}><span><b>{item.name}</b><ItemChoices choices={item.choices} /><small>{remaining ? `${remaining} un. disponível(is) para troca` : 'Já trocado'}</small></span><b>{money(credit)}</b></button>)}</div>
      </> : <>
        <div className="row between total"><span>Devolvido <b>{line.item.name}</b><ItemChoices choices={line.item.choices} /></span><strong>{money(line.credit)}</strong></div>
        {!replacement ? <>
          <label>Buscar produto para a troca<input type="search" placeholder="Nome ou SKU" value={productQuery} onChange={event => setProductQuery(event.target.value)} /></label>
          <div className="pos-operation-list">{replacementProducts.map(product => <button className="button outline" type="button" key={product.id} onClick={() => chooseProduct(product)}>
            <span>{product.name}</span><b>{product.sizes?.length ? 'Desde ' : ''}{money(startingPrice(product))}</b>
          </button>)}</div>
          {!replacementProducts.length && <Empty>Nenhum produto disponível para essa busca.</Empty>}
          <button type="button" className="button outline" onClick={() => setLineIndex(null)}>Voltar aos itens</button>
        </> : <form onSubmit={confirm}>
          <div className="row between"><span>Substituto <b>{replacement.name}</b><ItemChoices choices={replacement.choices} /></span><strong>{money(replacement.price)}</strong></div>
          <div className="row between total"><span>{amount > 0 ? 'Diferença a cobrar' : amount < 0 ? 'Troco em dinheiro' : 'Sem diferença'}</span><strong>{money(Math.abs(amount))}</strong></div>
          {amount > 0 && <label>Forma de pagamento da diferença<select name="method" required defaultValue=""><option value="">Selecione</option>{methods.map(method => <option key={method}>{method}</option>)}</select></label>}
          {amount < 0 && <small>Dinheiro disponível no caixa {money(availableCash)}</small>}
          {canRestockExchange(data, line.item) && <label className="pos-restock"><input type="checkbox" name="restock" /> Devolver o item ao estoque se estiver próprio para revenda</label>}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="row actions"><button type="button" className="button outline" onClick={resetReplacement}>Trocar substituto</button><button className="button primary" disabled={saving}>Confirmar troca</button></div>
        </form>}
      </>}
    </>}
  </Dialog>;
}
