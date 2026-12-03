import React from 'react';
import { Plus, X } from '@phosphor-icons/react';
import { href } from './ui';

export function validRecipe(recipe, ingredients) {
  return new Set(recipe.map(row => row.ingredientId)).size === recipe.length
    && recipe.every(row => ingredients.some(item => item.id === row.ingredientId)
      && Number.isSafeInteger(row.qty) && row.qty > 0);
}

export function RecipeFields({ legend, recipe = [], ingredients, onChange, hint }) {
  const update = (index, fields) => onChange(recipe.map((row, rowIndex) => rowIndex === index ? { ...row, ...fields } : row));
  return <fieldset className="option-group recipe-fields">
    <legend>{legend}</legend>
    {hint && <small>{hint}</small>}
    {!ingredients.length && <small><a href={href('inventory')}>Cadastrar insumos no estoque</a></small>}
    {recipe.map((row, index) => {
      const entry = ingredients.find(item => item.id === row.ingredientId);
      return <div className="recipe-row" key={index}>
        <label>Insumo
          <select value={row.ingredientId} onChange={event => update(index, { ingredientId: event.target.value })} required>
            <option value="">Selecionar insumo</option>
            {ingredients.map(item => <option key={item.id} value={item.id} disabled={recipe.some((other, i) => i !== index && other.ingredientId === item.id)}>
              {item.name} · {item.unit}
            </option>)}
          </select>
        </label>
        <label>Qtd.{entry ? ` (${entry.unit})` : ''}
          <input type="number" min="1" step="1" required value={row.qty}
            onChange={event => update(index, { qty: event.target.value === '' ? '' : Number(event.target.value) })} />
        </label>
        <button className="icon outline" type="button" aria-label={`Remover ${entry?.name ?? 'insumo da receita'}`}
          onClick={() => onChange(recipe.filter((_, i) => i !== index))}><X size={18} /></button>
      </div>;
    })}
    {recipe.length < ingredients.length && <button type="button" className="button outline"
      onClick={() => onChange([...recipe, { ingredientId: '', qty: '' }])}><Plus size={16} /> Vincular insumo</button>}
  </fieldset>;
}
