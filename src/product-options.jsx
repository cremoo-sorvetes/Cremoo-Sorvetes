import React, { useRef, useState } from 'react';
import { Plus } from '@phosphor-icons/react';
import { addonSurcharge, availableAddons, cartKeyFor, deliveryCartLines, invalidOptionGroup, money, posCartLines } from './store';
import { paidAddonPrice } from './paid-addons';
import { availableStock } from './recipe-stock.js';
import { Dialog, Empty, href, ProductPhoto, useShop } from './ui';
import { photoTypes, resizePhoto } from './image-upload';
import { cupVolume } from './cup-sizes.js';
import { CupSizeIcon } from './cup-size-icon';
import { RecipeFields, validRecipe } from './recipe-fields';
import { AppearanceButton } from './appearance-controls';

export function PhotoField({ label, photo, update }) {
  const revision = useRef(0);
  const [error, setError] = useState('');
  async function select(event) {
    const input = event.currentTarget;
    const token = ++revision.current;
    const file = input.files[0];
    input.setCustomValidity('');
    setError('');
    if (!file) return;
    input.setCustomValidity('Aguarde o processamento da imagem.');
    try {
      const canvas = await resizePhoto(file);
      if (token !== revision.current) return;
      update(canvas.toDataURL('image/webp', .72));
    } catch (error) {
      if (token !== revision.current) return;
      setError(error instanceof DOMException ? 'Não foi possível abrir essa imagem.' : error.message);
    }
    input.value = '';
    input.setCustomValidity('');
  }
  return <div className="photo-field">
    <ProductPhoto photo={photo} />
    <label>{label}<input type="file" accept={photoTypes.join(',')} onChange={select} /></label>
    {photo && <button className="button outline" type="button" onClick={() => update('')}>Remover foto</button>}
    {error && <small role="alert" className="error">{error}</small>}
  </div>;
}

export function Addons() {
  const { data, commitData, flushCloud, tell } = useShop();
  const [editing, setEditing] = useState(null);
  const [photo, setPhoto] = useState('');
  const [recipe, setRecipe] = useState([]);
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  function open(addon) {
    setEditing(addon);
    setPhoto(addon.photo ?? '');
    setRecipe(addon.recipe ?? []);
    setError('');
  }
  async function save(event) {
    event.preventDefault();
    if (saving) return;
    const fields = new FormData(event.currentTarget);
    const name = fields.get('name').trim();
    if (!name) return setError('Preencha o nome do acompanhamento.');
    if (!validRecipe(recipe, data.ingredients)) return setError('Confira os insumos e as quantidades do acompanhamento.');
    const addon = {
      ...editing, id: editing.id ?? crypto.randomUUID(), name, photo, recipe,
      price: Math.round(Number(fields.get('price')) * 100),
      retailPrice: fields.get('retailPrice') ? Math.round(Number(fields.get('retailPrice')) * 100) : null,
      active: fields.has('active')
    };
    setSaving(true);
    setError('');
    try {
      const queued = commitData(current => ({
        ...current,
        addons: editing.id ? current.addons.map(item => item.id === editing.id ? addon : item) : [...current.addons, addon]
      }), { optimistic: false });
      if (!queued || !await flushCloud()) return setError('Não foi possível confirmar a gravação. Tente novamente.');
      setEditing(null);
      tell('Acompanhamento salvo.');
    } finally { setSaving(false); }
  }
  return <>
    <div className="section-heading"><div><span className="eyebrow">Cardápio da loja</span><h1>Acompanhamentos</h1><p className="muted">Gerencie os adicionais que podem ser vinculados aos produtos.</p></div>
      <button className="button primary" onClick={() => open({})}><Plus size={18} /> Novo acompanhamento</button>
    </div>
    {!data.addons.length && <Empty>Cadastre um acompanhamento e vincule-o aos produtos que podem oferecê-lo.</Empty>}
    <div className="order-list">{data.addons.map(addon => <article className="panel row between" key={addon.id}>
      <div className="stock-product"><ProductPhoto photo={addon.photo} /><span><b>{addon.name}</b><small>No produto {money(addon.price)} · Avulso {money(paidAddonPrice(addon))} · {addon.active ? 'Disponível' : 'Desativado'}</small></span></div>
      <button className="button outline" onClick={() => open(addon)} aria-label={`Editar ${addon.name}`}>Editar</button>
    </article>)}</div>
    {editing && <Dialog title={editing.id ? 'Editar acompanhamento' : 'Novo acompanhamento'} close={() => { if (!saving) setEditing(null); }}>
      <form onSubmit={save}>
        <label>Nome do acompanhamento<input name="name" defaultValue={editing.name} required /></label>
        <label>Preço dentro do produto em reais<input type="number" name="price" min="0" step="0.01" defaultValue={(editing.price ?? 0) / 100} required /></label>
        <label>Preço avulso em reais<input type="number" name="retailPrice" min="0.01" step="0.01" defaultValue={editing.retailPrice ? editing.retailPrice / 100 : ''} />
          <small>Em branco, usa o preço do acompanhamento. As opções inclusas saem a R$ 2,50 avulsas.</small></label>
        <PhotoField label="Foto do acompanhamento" photo={photo} update={setPhoto} />
        {editing.ingredientIds?.length > 0 && <p className="notice">Insumos identificados: {data.ingredients.filter(item => editing.ingredientIds.includes(item.id)).map(item => item.name).join(' · ')}.</p>}
        <RecipeFields legend="Insumos por porção" ingredients={data.ingredients} recipe={recipe} onChange={setRecipe} />
        <label className="check"><input type="checkbox" name="active" defaultChecked={editing.active ?? true} /> Disponível para venda</label>
        {error && <p className="error" role="alert">{error}</p>}
        <button className="button primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar acompanhamento'}</button>
      </form>
    </Dialog>}
  </>;
}

export function ProductSelection({ product, cartKey, close, onChoose }) {
  const { data, changeCart, tell, operator } = useShop();
  const sizes = product.sizes ?? [];
  const extras = availableAddons(product, data.addons);
  const [step, setStep] = useState(sizes.length ? 'size' : 'extras');
  const [sizeId, setSizeId] = useState('');
  const [addonIds, setAddonIds] = useState([]);
  const [error, setError] = useState('');
  const size = sizes.find(item => item.id === sizeId);
  const selected = extras.filter(item => addonIds.includes(item.id));
  const groups = product.optionGroups ?? [];
  const standalone = extras.filter(item => !groups.some(group => group.addonIds.includes(item.id)));
  const hasOptions = Boolean(extras.length || groups.length);
  const held = onChoose || !cartKey ? [] : cartKey === 'cart' ? deliveryCartLines(data) : posCartLines(data);
  const checkStock = !operator || cartKey === 'cart';
  const selectedIds = selected.map(item => item.id);
  const surcharge = addonSurcharge(product, selectedIds);
  const total = (size?.price ?? product.price) + selected.reduce((sum, item) => sum + item.price, surcharge);
  function submit(event) {
    event.preventDefault();
    if (sizes.length && !size) return setError('Selecione o tamanho do copo.');
    if (checkStock && !availableStock(data, product, held, size ?? null, selected)) return setError('Os insumos não são suficientes para esta combinação.');
    if (step === 'size' && hasOptions) {
      setStep('extras');
      setError('');
      return;
    }
    const invalid = invalidOptionGroup(product, selectedIds);
    if (invalid) return setError(`Confira a quantidade de opções em ${invalid.name}.`);
    const key = cartKeyFor(product.id, sizeId, selectedIds);
    if (onChoose) return onChoose(key);
    if (changeCart(cartKey, key, 1)) {
      close();
      tell(cartKey === 'cart' ? 'Adicionado à sacola.' : 'Adicionado ao pedido.');
    }
  }
  function renderChoices(items, group) {
    const groupSelection = addonIds.filter(id => items.some(item => item.id === id));
    const count = groupSelection.length;
    const hasIncluded = Boolean(group?.extraPrice);
    const charged = hasIncluded ? new Set(groupSelection.slice(group.includedCount)) : null;
    return <fieldset key={group?.name ?? 'extras'} className="option-group motion-step">
      <legend>{group?.name ?? 'Acompanhamentos'} <small>{group?.min ? `Mín. ${group.min} · máx. ${group.max}`
        : group ? `Opcional · até ${group.max}` : 'Opcional'}</small></legend>
      {hasIncluded && <small>Até {group.includedCount} inclusos. A partir do {group.includedCount + 1}º, {money(group.extraPrice)} por adicional.</small>}
      {items.map(item => {
        const extraFee = charged?.has(item.id) ? group.extraPrice : 0;
        const price = item.price + extraFee;
        return <label className="option-row" key={item.id}>
          <input type="checkbox" checked={addonIds.includes(item.id)}
            disabled={!addonIds.includes(item.id) && ((group && count >= group.max) || checkStock && !availableStock(data, product, held, size ?? null, [...selected, item]))}
            onChange={event => {
              const checked = event.currentTarget.checked;
              setAddonIds(ids => checked ? [...ids, item.id] : ids.filter(id => id !== item.id));
              setError('');
            }} />
          {item.photo && <ProductPhoto photo={item.photo} />}
          <span>{item.name}</span>
          {price > 0
            ? <b className={extraFee ? 'motion-addon-price option-extra-fee' : 'motion-addon-price'}>+ {money(price)}</b>
            : !hasIncluded && <b className="motion-addon-price">Incluso</b>}
        </label>;
      })}
      {!items.length && <small>Sem opções disponíveis neste momento.</small>}
    </fieldset>;
  }
  const description = cartKey === 'cart' ? product.description : '';
  return <Dialog title={product.name} close={close}>
    <form onSubmit={submit} className="product-selection">
      <ProductPhoto photo={size?.photo || product.photo} />
      {description && <p className="product-selection-description muted">{description}</p>}
      {step === 'size' ? <fieldset key="size" className="option-group motion-step"><legend>Tamanho do copo <small>Obrigatório</small></legend>
        {sizes.map(item => <label className="option-row" key={item.id}>
          <input type="radio" name="cup-size" value={item.id} checked={item.id === sizeId}
            disabled={checkStock && !availableStock(data, product, held, item)} onChange={() => { setSizeId(item.id); setError(''); }} />
          {cupVolume(item) || !item.photo ? <CupSizeIcon volume={cupVolume(item)} /> : <ProductPhoto photo={item.photo} />}
          <span>{item.name}</span><b>{money(item.price)}</b>
        </label>)}
      </fieldset> : <>
        {size && hasOptions && <p className="muted">Tamanho: {size.name}</p>}
        {groups.map(group => renderChoices(extras.filter(item => group.addonIds.includes(item.id)), group))}
        {standalone.length > 0 && renderChoices(standalone)}
      </>}
      {error && <p className="error" role="alert">{error}</p>}
      {surcharge > 0 && <small>Adicionais excedentes: + {money(surcharge)}</small>}
      <div className="row between total" aria-live="polite"><span>{sizes.length && !size ? 'A partir de' : 'Total do item'}</span><strong key={total} className="motion-count">{money(sizes.length && !size ? Math.min(...sizes.map(item => item.price)) : total)}</strong></div>
      <div className="row actions">
        {step === 'extras' && !!sizes.length && <button type="button" className="button outline" onClick={() => setStep('size')}>Voltar ao tamanho</button>}
        <AppearanceButton type="submit" className="button primary motion-press">{step === 'size' && hasOptions ? 'Escolher opções' : onChoose ? 'Usar na troca' : cartKey === 'cart' ? 'Adicionar à sacola' : 'Adicionar ao pedido'}</AppearanceButton>
      </div>
    </form>
  </Dialog>;
}
