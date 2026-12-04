import React, { useRef, useState } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { Printer } from '@phosphor-icons/react';
import { Brand, Dialog, useShop } from './ui';
import { money, quantity } from './store';
import './order-print.css';

const receiptDate = new Intl.DateTimeFormat('pt-BR', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'America/Sao_Paulo'
});

function PreparationSlip({ order, settings, width }) {
  return <div className="thermal-slip" style={{ width: `${width}mm` }}>
    <header>
      <Brand settings={settings} linked={false} />
      {settings.unit && <div>{settings.unit}</div>}
      <h3>Comanda de copa</h3>
    </header>
    <div className="thermal-slip-identification">
      <strong>Pedido #{order.id}</strong>
      <div>Origem {order.channel === 'PDV' ? 'Balcão' : order.channel}</div>
      <time dateTime={order.created}>{receiptDate.format(new Date(order.created))}</time>
    </div>
    <ul>{order.items.map((item, index) => <li key={index}>
      <b>{item.qty} × {item.name}</b>
      {item.choices?.map((choice, choiceIndex) => <div className="thermal-slip-choice" key={choiceIndex}>+ {choice}</div>)}
      <div className="thermal-slip-amount">{money(item.price * item.qty)}</div>
    </li>)}</ul>
    <footer>
      <div><span>Quantidade de itens</span><b>{quantity(order.items)}</b></div>
      <div><span>Total do pedido</span><b>{money(order.total)}</b></div>
      <p>Via de preparo · Sem valor fiscal</p>
    </footer>
  </div>;
}

export function PreparationPrint({ order, close }) {
  const { data } = useShop();
  const [width, setWidth] = useState(80);
  const [pageHeight, setPageHeight] = useState(200);
  const preview = useRef(null);

  function print() {
    const height = Math.ceil(preview.current.firstElementChild.getBoundingClientRect().height * 25.4 / 96 + 2);
    flushSync(() => setPageHeight(height));
    window.print();
  }

  const slip = <PreparationSlip order={order} settings={data.settings} width={width} />;
  return createPortal(<>
    <Dialog title={`Comanda de copa · Pedido #${order.id}`} close={close} className="thermal-slip-dialog">
      <div className="row between thermal-slip-controls">
        <div className="row" role="group" aria-label="Largura da bobina">{[58, 80].map(size => <button type="button"
          className="button outline" key={size} aria-pressed={width === size} onClick={() => setWidth(size)}>{size} mm</button>)}</div>
        <button className="button primary" type="button" onClick={print}><Printer size={19} aria-hidden="true" /> Imprimir comanda</button>
      </div>
      <p className="muted">Selecione a mesma largura na impressora e use escala de 100%.</p>
      <div className="thermal-slip-preview" ref={preview}>{slip}</div>
    </Dialog>
    <div className="thermal-print-sheet" aria-hidden="true">
      <style>{`@page thermal-slip { size: ${width}mm ${pageHeight}mm; margin: 0; }`}</style>
      {slip}
    </div>
  </>, document.body);
}
