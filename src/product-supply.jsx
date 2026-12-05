import React, { useState } from 'react';
import { RecipeFields, validRecipe } from './recipe-fields';
import { saleAvailability } from './recipe-stock.js';
import { productStockMode } from './inventory-cost.js';
import { Dialog, href, useShop } from './ui';

export function ProductSupply({ product, close }) {
  const { data, commitData, flushCloud, tell } = useShop();
  const [mode, setMode] = useState(() => productStockMode(product));
  const [recipe, setRecipe] = useState(product.recipe ?? []);
  const [sizeRecipes, setSizeRecipes] = useState({});
  const [targetSizeId, setTargetSizeId] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const sizes = product.sizes?.map(size => ({ ...size, recipe: sizeRecipes[size.id] ?? size.recipe }));
  const draft = { ...product, stockMode: mode, recipe, sizes };
  const availability = saleAvailability(data, draft);
  const targetSize = sizes?.find(size => size.id === targetSizeId);
  const references = data.ingredients.filter(ingredient => product.ingredientIds?.includes(ingredient.id));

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
        <b>{Number.isFinite(availability.stock) && availability.stock > 0 ? `${availability.stock} porções disponíveis` : availability.label}</b>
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
        {references.length > 0 && <div className="notice"><b>Insumos identificados no cardápio</b>
          <small>{references.map(item => item.name).join(' · ')}</small>
          <small>Informe abaixo a quantidade por porção para ativar a baixa automática.</small>
        </div>}
        {!!sizes?.length && <label>Aplicar baixa automática em
          <select value={targetSizeId} onChange={event => setTargetSizeId(event.target.value)}>
            <option value="">Todos os tamanhos (padrão)</option>
            {sizes.map(size => <option key={size.id} value={size.id}>{size.name}{size.recipe?.length ? ' · configurado' : ''}</option>)}
          </select>
        </label>}
        {targetSize ? <RecipeFields legend={`Insumos por venda de ${targetSize.name}`} recipe={targetSize.recipe} ingredients={data.ingredients}
          onChange={value => setSizeRecipes(current => ({ ...current, [targetSize.id]: value }))}
          hint="Os insumos desta lista substituem a configuração padrão para este tamanho." />
          : <RecipeFields legend="Insumos por venda" recipe={recipe} ingredients={data.ingredients} onChange={setRecipe}
            hint="Vincule apenas os itens que devem ser baixados automaticamente. Com a lista vazia, você pode registrar as baixas no estoque." />}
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
