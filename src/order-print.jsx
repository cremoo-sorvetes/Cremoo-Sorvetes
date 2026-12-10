import React, { useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Printer } from '@phosphor-icons/react';
import { Brand, Dialog, useShop } from './ui';
import { money, quantity } from './store';
import { cloudRequest } from './cloud-client';
import { deliveryStatuses } from './partner-program.js';
import './order-print.css';

const receiptDate = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo'
});

function PreparationSlip({ order, settings, width }) {
  const delivery = order.channel === 'Delivery';
  return <div className="thermal-slip" style={{ width: `${width}mm` }}>
    <header>
      <Brand settings={settings} linked={false} />
      {settings.unit && <div>{settings.unit}</div>}
      <h3>{delivery ? 'Via de coleta' : 'Comanda de copa'}</h3>
    </header>
    <div className="thermal-slip-identification">
      <strong>Pedido #{order.id}</strong>
      <div>Origem {order.channel === 'PDV' ? 'Balcão' : order.channel}</div>
      <time dateTime={order.created}>{receiptDate.format(new Date(order.created))}</time>
      {delivery && <><div>{order.contact?.name ?? order.customerName}</div><div>{order.address}</div></>}
    </div>
    <ul>{order.items.map((item, index) => <li key={index}>
      <b>{item.qty} × {item.name}</b>
      {item.choices?.map((choice, choiceIndex) => <div className="thermal-slip-choice" key={choiceIndex}>+ {choice}</div>)}
      {item.preparation && <div className="thermal-slip-preparation"><strong>Preparo</strong><div>{item.preparation}</div></div>}
      <div className="thermal-slip-amount">{money(item.price * item.qty)}</div>
    </li>)}</ul>
    <footer>
      <div><span>Quantidade de itens</span><b>{quantity(order.items)}</b></div>
      <div><span>Total do pedido</span><b>{money(order.total)}</b></div>
      <p>{delivery ? 'Via operacional · Sem valor fiscal' : 'Via de preparo · Sem valor fiscal'}</p>
    </footer>
  </div>;
}

function PaperWidth({ width, onChange }) {
  return <div className="row" role="group" aria-label="Largura da bobina">
    {[58, 80].map(size => <button type="button" className="button outline" key={size}
      aria-pressed={width === size} onClick={() => onChange(size)}>{size} mm</button>)}
  </div>;
}

export function PreparationPrint({ order, close }) {
  const { data } = useShop();
  const [width, setWidth] = useState(80);
  const delivery = order.channel === 'Delivery';

  const slip = <PreparationSlip order={order} settings={data.settings} width={width} />;
  return createPortal(
    <Dialog title={`${delivery ? 'Via de coleta' : 'Comanda de copa'} · Pedido #${order.id}`} close={close} className="thermal-slip-dialog">
      <div className="row actions thermal-slip-controls">
        <PaperWidth width={width} onChange={setWidth} />
        <ThermalPdfButton order={order} width={width} label={delivery ? 'Imprimir via de coleta' : 'Imprimir comanda'} />
      </div>
      <p className="muted">No PDF, use a largura da bobina e escala de 100% (tamanho real).</p>
      <div className="thermal-slip-preview">{slip}</div>
    </Dialog>, document.body);
}

function ThermalPdfButton({ order, orderId = order.id, width, fiscal = false, reprint = false, label }) {
  const { data } = useShop();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const lock = useRef(false);
  const delivery = order?.channel === 'Delivery' && deliveryStatuses.includes(order.status);

  async function openPrint() {
    if (lock.current) return;
    lock.current = true;
    const preview = window.open('', '_blank');
    if (preview) {
      preview.opener = null;
      preview.document.title = 'Preparando impressão MooBerry';
      preview.document.body.textContent = 'Preparando o PDF para a bobina…';
    }
    setBusy(true);
    setError('');
    try {
      const [fiscalDocument, { thermalPdf }, logo, handoff] = await Promise.all([
        fiscal || reprint ? cloudRequest('/api/fiscal?' + new URLSearchParams({
          order: orderId, file: `pdf${width}`, ...(reprint && { reprint: '1' })
        })) : null,
        import('./order-print-pdf.js'),
        order && data.settings.name === 'MooBerry' ? fetch('/art/mooberry/logo.png')
          .then(response => response.ok ? response.arrayBuffer() : null).catch(() => null) : null,
        delivery ? cloudRequest('/api/partners?' + new URLSearchParams({ pickup: orderId })) : null
      ]);
      const demo = reprint && fiscalDocument?.demo === true;
      if ((fiscal || reprint) && !demo && !fiscalDocument?.file) throw new Error('O PDF fiscal não está disponível para este pedido.');
      const printOrder = reprint && !demo && !handoff ? undefined : order;
      const pdf = await thermalPdf(fiscalDocument?.file, printOrder, data.settings, width, logo, { demo, handoff });
      const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
      if (preview && !preview.closed) preview.location.replace(url);
      else {
        const anchor = document.createElement('a');
        anchor.href = url;
        anchor.download = `mooberry-${demo ? 'demonstrativo' : fiscal || reprint ? 'danfe' : 'comanda'}-${orderId}-${width}mm.pdf`;
        anchor.click();
      }
      setTimeout(() => URL.revokeObjectURL(url), 120_000);
    } catch (failure) {
      preview?.close();
      setError(failure.message);
    } finally { lock.current = false; setBusy(false); }
  }

  return <>
    <button type="button" className="button primary" disabled={busy} onClick={openPrint}><Printer size={19} aria-hidden="true" />
      {busy ? 'Preparando…' : label}</button>
    {error && <p className="error" role="alert">{error}</p>}
  </>;
}

export function ReceiptReprint({ order, close }) {
  const [width, setWidth] = useState(80);
  return createPortal(<Dialog title={`Reimprimir notinha · Pedido #${order.id}`} close={close} className="thermal-slip-dialog">
    <p>O PDV usa a nota autorizada quando disponível. Com a emissão em produção desativada, o comprovante será demonstrativo e sem valor fiscal.</p>
    {order.channel === 'Delivery' && <p>Para um pedido de delivery ativo, a via operacional sai junto com a notinha e traz o código enquanto a coleta estiver pendente.</p>}
    <div className="row actions thermal-slip-controls">
      <PaperWidth width={width} onChange={setWidth} />
      <ThermalPdfButton order={order} width={width} reprint label="Abrir PDF para impressão" />
    </div>
    <p className="muted">Na impressora, use a largura da bobina e escala de 100% (tamanho real).</p>
  </Dialog>, document.body);
}

export function CombinedFiscalPrint({ orderId, order }) {
  const [width, setWidth] = useState(80);
  return <div className="thermal-slip-batch">
    <div className="row actions thermal-slip-controls" role="group" aria-label="Impressão da venda">
      <PaperWidth width={width} onChange={setWidth} />
      <ThermalPdfButton orderId={orderId} width={width} fiscal label="Imprimir notinha" />
      {order && <ThermalPdfButton order={order} orderId={orderId} width={width} fiscal label="Imprimir notinha e comanda" />}
    </div>
    <small>{order && 'O PDF abre com a notinha primeiro. '}Use a largura da bobina e escala de 100% (tamanho real).</small>
  </div>;
}
