import React, { useId, useState } from 'react';
import { CaretDown, Check, MagnifyingGlassPlus, Plus } from '@phosphor-icons/react';
import { CollectionIcon } from './collection-icon';
import { paidAddonCollection, paidAddonProducts } from './paid-addons';
import { availableStock } from './recipe-stock';
import { money } from './store';
import { Dialog, ProductPhoto, useShop } from './ui';
import './paid-addon-shelf.css';

export function PaidAddonCards({ products, basket, inCart = false }) {
  const { data, changeCart, tell } = useShop();
  const [announcement, setAnnouncement] = useState('');
  const [preview, setPreview] = useState(null);
  return <>
    <ul className={`paid-addon-cards${inCart ? '' : ' paid-addon-gallery'}`}>
      {products.map(product => {
        const qty = data.cart[product.id] ?? 0;
        const available = availableStock(data, product, basket) > 0;
        return <li className="paid-addon-card" key={product.id}>
          {product.photo ? <button className="paid-addon-visual" type="button" aria-haspopup="dialog"
            aria-label={`Ver foto de ${product.name}`} onClick={() => setPreview(product)}>
            <ProductPhoto photo={product.photo} />
            <span className="paid-addon-zoom"><MagnifyingGlassPlus size={14} aria-hidden="true" /></span>
          </button> : <div className="paid-addon-visual">
            <ProductPhoto fallback={<CollectionIcon name={paidAddonCollection} />} />
          </div>}
          <div className="paid-addon-copy">
            <h3>{product.name}</h3>
            <strong>{money(product.price)}</strong>
            {!available && !qty && <small>Esgotado</small>}
          </div>
          <button type="button" className="paid-addon-add motion-press" disabled={!available}
            aria-label={`Adicionar ${product.name} à sacola por ${money(product.price)}`}
            onClick={() => {
              if (changeCart('cart', product.id, 1)) {
                if (inCart) setAnnouncement(`${product.name} · ${qty + 1} na sacola`);
                else tell('Adicionado à sacola.');
              }
            }}>
            {qty > 0 ? <span key={qty} className="motion-count"><Check size={14} aria-hidden="true" />{qty}</span>
              : <Plus size={19} aria-hidden="true" />}
          </button>
        </li>;
      })}
      {inCart && <li className="sr-only" role="status">{announcement}</li>}
    </ul>
    {preview && <Dialog title={preview.name} className="paid-addon-preview" close={() => setPreview(null)}>
      <ProductPhoto photo={preview.photo} />
      <p>Porção avulsa <strong>{money(preview.price)}</strong></p>
    </Dialog>}
  </>;
}

export function CartAddons({ items }) {
  const { data } = useShop();
  const title = useId();
  const [expanded, setExpanded] = useState(false);
  if (!items.length) return null;
  const related = new Set(items.flatMap(item => data.products.find(product => product.id === item.id)?.addonIds ?? []));
  const choices = paidAddonProducts(data).filter(product => product.active &&
    (availableStock(data, product, items) > 0 || data.cart[product.id]));
  choices.sort((a, b) => Number(b.linkedAddonIds.some(id => related.has(id))) - Number(a.linkedAddonIds.some(id => related.has(id)))
    || b.price - a.price || a.name.localeCompare(b.name, 'pt-BR'));
  if (!choices.length) return null;
  return <section className="cart-addons" aria-labelledby={title}>
    <div className="cart-addons-heading">
      <span className="cart-addons-icon"><CollectionIcon name={paidAddonCollection} /></span>
      <div><h3 id={title}>Mais um toque?</h3><p>Adicionais pagos em porções avulsas.</p></div>
    </div>
    <PaidAddonCards products={expanded ? choices : choices.slice(0, 3)} basket={items} inCart />
    {choices.length > 3 && <button type="button" className="cart-addons-more" aria-expanded={expanded} onClick={() => setExpanded(!expanded)}>
      {expanded ? 'Ver menos adicionais' : `Ver os ${choices.length} adicionais`} <CaretDown size={15} aria-hidden="true" />
    </button>}
  </section>;
}
