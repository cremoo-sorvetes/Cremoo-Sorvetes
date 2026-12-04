import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Crosshair, MapPin } from '@phosphor-icons/react';
import { addressLimits, brazilianStates, formatPostalCode, normalizeLocation } from './delivery-address.js';
import { applyAddressSuggestion, lookupDeliveryAddress } from './reverse-geocode.js';
import { Brand, Dialog, useShop } from './ui';

const errors = {
  1: 'Permissão de localização negada. Você pode liberá-la nas configurações do site ou preencher o endereço manualmente.',
  2: 'O dispositivo não conseguiu determinar sua localização. Tente novamente ou preencha o endereço manualmente.',
  3: 'A busca demorou demais. Tente novamente em um local com sinal melhor.'
};

export function DeliveryAddressFields({ value, onChange, required = false, postalRequired = false }) {
  const { data } = useShop();
  const [confirm, setConfirm] = useState(false);
  const [progress, setProgress] = useState('');
  const [addressFound, setAddressFound] = useState(false);
  const [error, setError] = useState('');
  const mounted = useRef(false);
  const lookup = useRef(null);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      lookup.current?.abort();
    };
  }, []);

  function locate() {
    setConfirm(false);
    setError('');
    if (!globalThis.isSecureContext || !navigator.geolocation) {
      setError('A localização está indisponível neste navegador. Abra a loja por HTTPS ou preencha o endereço manualmente.');
      return;
    }
    setProgress('Buscando localização…');
    navigator.geolocation.getCurrentPosition(async position => {
      if (!mounted.current) return;
      const location = normalizeLocation(position.coords);
      if (!location) {
        setError('Não foi possível validar sua localização. Tente novamente.');
        setProgress('');
        return;
      }
      setProgress('Consultando endereço…');
      const request = new AbortController();
      lookup.current = request;
      let suggestion = {};
      try { suggestion = await lookupDeliveryAddress(location, request.signal); }
      catch {
        if (!request.signal.aborted) setError('A consulta de endereço está indisponível. Preencha os campos ou tente novamente.');
      }
      if (request.signal.aborted) return;
      onChange(previous => applyAddressSuggestion(previous, value, suggestion, location));
      const found = Object.keys(suggestion).length > 0;
      setAddressFound(found);
      setProgress('');
      if (!found) setError(previous => previous || 'A consulta não encontrou um endereço neste ponto. Preencha os campos manualmente.');
    }, failure => {
      if (!mounted.current) return;
      setProgress('');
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
      <button className="button outline" type="button" disabled={Boolean(progress)} onClick={() => setConfirm(true)}>
        <Crosshair size={20} aria-hidden="true" />
        {value.location ? 'Atualizar localização' : 'Usar minha localização'}
      </button>
      {value.location && !progress && <button className="button outline" type="button" onClick={() => {
        setError('');
        onChange(previous => ({ ...previous, location: null }));
      }}>Remover localização</button>}
      <div className="delivery-location-status" role="status">
        {progress ? <p>{progress}</p> : value.location && <p><MapPin size={18} aria-hidden="true" />
          Localização capturada. Precisão estimada de {value.location.accuracy} m.</p>}
        {addressFound && !progress && <p>Confira e edite o endereço sugerido antes de salvar. Dados do <a
          href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap</a>.</p>}
      </div>
      {error && <p role="alert" className="error">{error}</p>}
    </div>
    <div className="delivery-address-short-row">
      {field('postalCode', 'CEP', { required: postalRequired, autoComplete: 'shipping postal-code', inputMode: 'numeric', placeholder: '00000-000', pattern: '[0-9]{5}-?[0-9]{3}' })}
      {field('number', 'Número', { required, placeholder: '120 ou S/N' })}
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
      <p>O navegador vai pedir permissão para localizar seu dispositivo. Usaremos a posição para consultar o endereço no Photon, com dados do OpenStreetMap. Você poderá revisar os campos antes de salvar.</p>
      <div className="row actions">
        <button type="button" className="button primary" onClick={locate}>Permitir localização</button>
        <button type="button" className="button outline" onClick={() => setConfirm(false)}>Agora não</button>
      </div>
    </Dialog>, document.body)}
  </fieldset>;
}
