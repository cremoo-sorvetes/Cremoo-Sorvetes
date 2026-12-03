import React, { useState } from 'react';
import { RecipeFields, validRecipe } from './recipe-fields';
import { saleAvailability } from './recipe-stock.js';
import { Dialog, href, useShop } from './ui';

export function ProductSupply({ product, close }) {
  const { data, commitData, flushCloud, tell } = useShop();
  const [mode, setMode] = useState(product.stockMode ?? (product.stock > 0 ? 'unit' : 'recipe'));
  const [recipe, setRecipe] = useState(product.recipe ?? []);
  const [sizeRecipes, setSizeRecipes] = useState({});
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const sizes = product.sizes?.map(size => ({ ...size, recipe: sizeRecipes[size.id] ?? size.recipe }));
  const draft = { ...product, stockMode: mode, recipe, sizes };
  const availability = saleAvailability(data, draft);

  async function save(event) {
    event.preventDefault();
    if (saving) return;
    if (mode === 'recipe' && ![recipe, ...(sizes ?? []).map(size => size.recipe ?? [])].every(rows => validRecipe(rows, data.ingredients))) {
      return setError('Confira os insumos e as quantidades de cada receita.');
    }
    setError('');
    setSaving(true);
    try {
      const queued = commitData(current => ({
        ...current,
        products: current.products.map(item => item.id !== product.id ? item : {
          ...item, stockMode: mode, recipe,
          ...(item.sizes && { sizes: item.sizes.map(size => Object.hasOwn(sizeRecipes, size.id) ? { ...size, recipe: sizeRecipes[size.id] } : size) })
        })
      }), { optimistic: false });
      if (!queued || !await flushCloud()) return setError('Não foi possível confirmar a gravação. Tente novamente.');
      close();
      tell('Disponibilidade atualizada.');
    } finally {
      setSaving(false);
    }
  }

  return <Dialog title={`Disponibilidade de ${product.name}`} close={() => { if (!saving) close(); }}>
    <form className="product-supply" onSubmit={save}>
      <div className="notice product-supply-status" aria-live="polite">
        <b>{availability.stock ? `${availability.stock} porções disponíveis` : availability.label}</b>
        {availability.detail && <small>{availability.detail}</small>}
        {availability.shortages?.map(({ name, items }, index) => <div key={index}>
          {name && <b>{name}</b>}
          <ul>{items.map((item, itemIndex) => <li key={itemIndex}>
            {item.name} · saldo {item.stock}{item.unit ? ` ${item.unit}` : ''}, precisa de {item.required}{item.unit ? ` ${item.unit}` : ''}
          </li>)}</ul>
        </div>)}
      </div>
      <label>Como o produto é vendido<select value={mode} onChange={event => setMode(event.target.value)}>
        <option value="recipe">Montado na hora</option>
        <option value="unit">Item pronto por unidade</option>
      </select></label>
      {mode === 'recipe' ? <>
        <RecipeFields legend="O que vai em uma porção?" recipe={recipe} ingredients={data.ingredients}
          onChange={setRecipe} hint="Esta receita vale para todos os tamanhos, a menos que você defina uma diferente abaixo." />
        {!!sizes?.length && <details className="product-supply-sizes" open={sizes.some(size => size.recipe?.length) || undefined}>
          <summary>Quantidades diferentes por tamanho</summary>
          {sizes.map(size => <RecipeFields key={size.id} legend={size.name} recipe={size.recipe} ingredients={data.ingredients}
            onChange={value => setSizeRecipes(current => ({ ...current, [size.id]: value }))}
            hint="Preencha apenas se este tamanho tiver uma receita diferente." />)}
        </details>}
      </> : <small>Registre as entradas deste produto em Estoque → Itens prontos.</small>}
      {error && <p role="alert" className="error">{error}</p>}
      <div className="row actions">
        <button className="button primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar disponibilidade'}</button>
        <a className="button outline" href={href('inventory')}>Abrir estoque</a>
        {!product.active && <a className="button outline" href={href('menu')}>Abrir cardápio</a>}
      </div>
    </form>
  </Dialog>;
}
