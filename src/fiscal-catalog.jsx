import React, { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { fiscalModelFields, fiscalProductFields, incompleteFiscalFields, validFiscalField } from './fiscal-fields';
import { OptionPicker } from './option-picker';
import { searchText } from './store';
import { Dialog } from './ui';

function TaxFields({ descriptors, values, update, regime }) {
  const prefix = useId();
  const [touched, setTouched] = useState({});
  return <div className="form-grid">{descriptors.map(field => {
    const value = values[field.name] ?? '';
    const invalid = touched[field.name] && Boolean(value.trim()) && !validFiscalField(field, value.trim(), regime);
    const helpId = prefix + field.name;
    return <label key={field.name}>{field.label}
      <input value={value} inputMode={field.name === 'codigo_beneficio_fiscal' ? 'text' : 'numeric'}
        maxLength={14} aria-invalid={invalid || undefined} aria-describedby={helpId}
        onBlur={() => setTouched(current => ({ ...current, [field.name]: true }))}
        onChange={event => update({ ...values, [field.name]: event.target.value })} />
      <small id={helpId} className={invalid ? 'error' : undefined}>{invalid ? 'Confira o formato e o regime selecionado. ' : ''}{field.help}</small>
    </label>;
  })}</div>;
}

function FiscalCatalogEditor({ editor, models, regime, update, close }) {
  const isModel = editor.type === 'model';
  const descriptors = isModel ? fiscalModelFields : fiscalProductFields;
  const [fields, setFields] = useState(editor.fields);
  const [name, setName] = useState(editor.name);
  const [modelId, setModelId] = useState('');
  const [error, setError] = useState('');
  const model = models.find(item => item.id === modelId);
  const availableModels = models.map(item => ({ value: item.id, label: item.name }));

  function apply() {
    const values = Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));
    const invalid = descriptors.find(field => values[field.name] && !validFiscalField(field, values[field.name], isModel ? undefined : regime));
    if (invalid) return setError('Confira ' + invalid.label + '.');
    if (isModel && (!name.trim() || !Object.keys(values).length)) return setError('Informe um nome e pelo menos um dado fiscal.');
    if (isModel && models.some(item => item.id !== editor.id && searchText(item.name) === searchText(name))) {
      return setError('Já existe um modelo com esse nome.');
    }
    update({ ...editor, name: name.trim(), fields: values });
  }

  return createPortal(<Dialog wide title={isModel ? (editor.id ? 'Editar modelo fiscal' : 'Novo modelo fiscal') : 'Dados fiscais · ' + editor.name} close={close}>
    {isModel ? <>
      <label>Nome do modelo<input value={name} maxLength={64} onChange={event => setName(event.target.value)} /></label>
      <p className="muted">Preencha os dados em comum. Deixe em branco o que varia por produto, como o NCM ou o CEST.</p>
    </> : !!models.length && <div className="fiscal-toolbar">
      <OptionPicker label="Modelo para preencher" value={modelId} onChange={setModelId}
        options={[{ value: '', label: 'Selecione um modelo' }, ...availableModels]} />
      <button type="button" className="button outline" disabled={!model} onClick={() => setFields(current => ({ ...current, ...model.fields }))}>Preencher com modelo</button>
    </div>}
    <TaxFields descriptors={descriptors} values={fields} update={setFields} regime={isModel ? undefined : regime} />
    {error && <p className="error" role="alert">{error}</p>}
    <div className="row actions"><button type="button" className="button primary" onClick={apply}>Aplicar ao rascunho</button>
      <button type="button" className="button outline" onClick={close}>Cancelar</button></div>
  </Dialog>, document.body);
}

export function FiscalCatalog({ models, products, rules, regime, change }) {
  const [collection, setCollection] = useState('');
  const [query, setQuery] = useState('');
  const [selection, setSelection] = useState([]);
  const [modelId, setModelId] = useState('');
  const [replace, setReplace] = useState(false);
  const [editor, setEditor] = useState(null);
  const [status, setStatus] = useState('');
  const model = models.find(item => item.id === modelId);
  const collections = [...new Set(products.map(product => product.category).filter(Boolean))];
  const visible = products.filter(product => (!collection || product.category === collection)
    && searchText(product.name + ' ' + (product.sku ?? '')).includes(searchText(query)));
  const selected = visible.filter(product => selection.includes(product.id));
  const pending = products.filter(product => product.active && incompleteFiscalFields(rules[product.id], regime).length).length;

  function applyModel() {
    const staged = { ...rules };
    for (const product of selected) {
      const current = staged[product.id] ?? {};
      const fields = Object.fromEntries(Object.entries(model.fields).filter(([name]) => replace || !current[name]));
      staged[product.id] = { ...current, ...fields };
    }
    change('rules', staged);
    setSelection([]);
    setStatus(`${selected.length} produto(s) revisado(s) pelo modelo. Confira as pendências e salve a configuração fiscal.`);
  }

  function updateEditor(draft) {
    if (draft.type === 'product') change('rules', { ...rules, [draft.id]: draft.fields });
    else {
      const next = { id: draft.id || crypto.randomUUID(), name: draft.name, fields: draft.fields };
      change('models', draft.id ? models.map(item => item.id === draft.id ? next : item) : [...models, next]);
    }
    setEditor(null);
    setStatus('Alteração no rascunho. Use Salvar configuração fiscal para gravar.');
  }

  return <>
    <fieldset><legend>Modelos fiscais</legend>
      <p className="muted">Cadastre os dados que se repetem e reutilize o modelo nos produtos com a mesma tributação.</p>
      <div className="row actions">
        <button type="button" className="button outline" onClick={() => setEditor({ type: 'model', name: '', fields: {} })}>Novo modelo fiscal</button>
      </div>
      {!!models.length && <ul className="plain-list fiscal-model-list">{models.map(item => <li className="row between" key={item.id}>
        <span><strong>{item.name}</strong>{item.fields.codigo_ncm && <small>NCM {item.fields.codigo_ncm}</small>}</span>
        <button type="button" className="button outline" onClick={() => setEditor({ ...item, type: 'model' })}>Editar modelo</button>
      </li>)}</ul>}
    </fieldset>
    <fieldset><legend>Dados fiscais dos produtos</legend>
      {!products.length ? <p className="muted">Cadastre produtos no cardápio para preencher os dados fiscais.</p> : <>
        <p className="muted">{pending ? `${pending} produto(s) ativo(s) com dados pendentes.` : 'Os produtos ativos têm os campos fiscais obrigatórios preenchidos.'}</p>
        <div className="form-grid">
          <label>Buscar produto<input type="search" placeholder="Nome ou SKU" value={query} onChange={event => { setQuery(event.target.value); setSelection([]); }} /></label>
          <OptionPicker label="Coleção" value={collection} onChange={value => { setCollection(value); setSelection([]); }}
            options={[{ value: '', label: 'Todas as coleções' }, ...collections.map(value => ({ value, label: value }))]} />
        </div>
        {!!models.length && !!visible.length && <>
          <div className="fiscal-toolbar">
            <OptionPicker label="Modelo para aplicar em lote" value={modelId} onChange={setModelId}
              options={[{ value: '', label: 'Selecione um modelo' }, ...models.map(item => ({ value: item.id, label: item.name }))]} />
            <button type="button" className="button outline" disabled={!model || !selected.length} onClick={applyModel}>Aplicar a {selected.length} produto(s)</button>
          </div>
          <label className="pos-split-option"><input type="checkbox" checked={replace} onChange={event => setReplace(event.target.checked)} /> Substituir campos já preenchidos pelo modelo</label>
          <label className="pos-split-option"><input type="checkbox" checked={selected.length === visible.length}
            onChange={event => setSelection(event.target.checked ? visible.map(product => product.id) : [])} /> Selecionar os {visible.length} produtos exibidos</label>
        </>}
        {!visible.length && <p className="muted">Nenhum produto encontrado.</p>}
        <ul className="plain-list fiscal-model-list">{visible.map(product => {
          const rule = rules[product.id];
          const missing = incompleteFiscalFields(rule, regime);
          return <li className="row between" key={product.id}>
            <span className="fiscal-product-info">
              {!!models.length && <input type="checkbox" aria-label={`Selecionar ${product.name}`} checked={selection.includes(product.id)}
                onChange={event => setSelection(current => event.target.checked ? [...current, product.id] : current.filter(id => id !== product.id))} />}
              <span><strong>{product.name}</strong><small>{[product.category, rule?.codigo_ncm && 'NCM ' + rule.codigo_ncm].filter(Boolean).join(' · ')}</small></span>
            </span>
            <span className="row actions">
              <span className={missing.length ? 'badge' : 'badge good'}>{missing.length ? 'Pendente' : 'Completo'}</span>
              <button type="button" className="button outline" aria-label={`Editar dados fiscais de ${product.name}`}
                onClick={() => setEditor({ type: 'product', id: product.id, name: product.name, fields: rule ?? {} })}>Editar</button>
            </span>
          </li>;
        })}</ul>
      </>}
      {status && <p role="status">{status}</p>}
    </fieldset>
    {editor && <FiscalCatalogEditor key={editor.id ?? 'new-model'} editor={editor} models={models} regime={regime} update={updateEditor} close={() => setEditor(null)} />}
  </>;
}
