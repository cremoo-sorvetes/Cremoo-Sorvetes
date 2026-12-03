import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Crosshair, MapPin } from '@phosphor-icons/react';
import { addressLimits, brazilianStates, formatPostalCode, normalizeLocation } from './delivery-address.js';
import { Brand, Dialog, useShop } from './ui';

const errors = {
  1: 'Permissão de localização negada. Você pode liberá-la nas configurações do site ou preencher o endereço manualmente.',
  2: 'O dispositivo não conseguiu determinar sua localização. Tente novamente ou preencha o endereço manualmente.',
  3: 'A busca demorou demais. Tente novamente em um local com sinal melhor.'
};

export function DeliveryAddressFields({ value, onChange, required = false }) {
  const { data } = useShop();
  const [confirm, setConfirm] = useState(false);
  const [locating, setLocating] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(false);
  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  function locate() {
    setConfirm(false);
    setError('');
    if (!globalThis.isSecureContext || !navigator.geolocation) {
      setError('A localização está indisponível neste navegador. Abra a loja por HTTPS ou preencha o endereço manualmente.');
      return;
    }
    setLocating(true);
    navigator.geolocation.getCurrentPosition(position => {
      if (!mounted.current) return;
      const location = normalizeLocation(position.coords);
      setLocating(false);
      if (location) onChange(previous => ({ ...previous, location }));
      else setError('Não foi possível validar sua localização. Tente novamente.');
    }, failure => {
      if (!mounted.current) return;
      setLocating(false);
      setError(errors[failure.code] ?? errors[2]);
    }, { enableHighAccuracy: true, timeout: 15000, maximumAge: 0 });
  }

  function field(key, label, props = {}) {
    return <label>{label}
      <input name={key} value={value[key]} maxLength={addressLimits[key]} {...props}
        onChange={event => {
          const input = event.target.value;
          onChange(previous => ({ ...previous, [key]: key === 'postalCode' ? formatPostalCode(input) : input }));
        }} />
    </label>;
  }

  return <fieldset className="delivery-address-fields">
    <legend>Endereço de entrega</legend>
    <div className="delivery-location">
      <button className="button outline" type="button" disabled={locating} onClick={() => setConfirm(true)}>
        <Crosshair size={20} aria-hidden="true" />
        {locating ? 'Buscando localização…' : value.location ? 'Atualizar localização' : 'Usar minha localização'}
      </button>
      {value.location && !locating && <button className="button outline" type="button" onClick={() => {
        setError('');
        onChange(previous => ({ ...previous, location: null }));
      }}>Remover localização</button>}
      {value.location && <p role="status"><MapPin size={18} aria-hidden="true" />
        Localização capturada. Precisão estimada de {value.location.accuracy} m.</p>}
      {error && <p role="alert" className="error">{error}</p>}
    </div>
    <div className="delivery-address-short-row">
      {field('postalCode', 'CEP', { autoComplete: 'shipping postal-code', inputMode: 'numeric', placeholder: '00000-000', pattern: '[0-9]{5}-?[0-9]{3}' })}
      {field('number', 'Número', { required, placeholder: 'Ex. 120 ou S/N' })}
    </div>
    {field('street', 'Rua ou avenida', { required, autoComplete: 'shipping address-line1' })}
    {field('complement', 'Complemento', { autoComplete: 'shipping address-line2', placeholder: 'Apartamento, bloco ou casa dos fundos' })}
    {field('district', 'Bairro', { required, autoComplete: 'shipping address-level3' })}
    <div className="delivery-address-city-row">
      {field('city', 'Cidade', { required, autoComplete: 'shipping address-level2' })}
      <label>UF<select name="state" required={required} autoComplete="shipping address-level1" value={value.state}
        onChange={event => {
          const state = event.target.value;
          onChange(previous => ({ ...previous, state }));
        }}>
        <option value="">UF</option>
        {brazilianStates.map(state => <option key={state}>{state}</option>)}
      </select></label>
    </div>
    {field('reference', 'Ponto de referência', { placeholder: 'Ex. portão branco ao lado da farmácia' })}
    {confirm && createPortal(<Dialog title="Usar minha localização" className="delivery-location-dialog" close={() => setConfirm(false)}>
      <Brand settings={data.settings} linked={false} />
      <p>O navegador vai pedir permissão para localizar seu dispositivo. A loja poderá consultar essa posição no pedido de entrega. Confira também a rua e o número antes de salvar.</p>
      <div className="row actions">
        <button type="button" className="button primary" onClick={locate}>Permitir localização</button>
        <button type="button" className="button outline" onClick={() => setConfirm(false)}>Agora não</button>
      </div>
    </Dialog>, document.body)}
  </fieldset>;
}
