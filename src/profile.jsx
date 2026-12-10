import React, { lazy, Suspense, useRef, useState } from 'react';
import { CaretDown, MapPin, SignOut, UserCircle } from '@phosphor-icons/react';
import { AvatarPicker, AvatarUpload, CustomerAvatar } from './customer-avatar';
import { addressDraft, deliveryAddressText, normalizeDeliveryAddress } from './delivery-address.js';
import { DeliveryAddressFields } from './delivery-address-fields';
import { MarketingPreferences } from './marketing-preferences-form';
import { go, href, useShop } from './ui';
import './profile.css';

const ProfilePartners = lazy(() => import('./partners-ui').then(module => ({ default: module.ProfilePartners })));

function CustomerProfile({ customer }) {
  const { data, signOut, tell, deliveryAddress, updateProfile, saveMarketingPreferences } = useShop();
  const [avatarVersion, setAvatarVersion] = useState(0);
  const [avatarPickerOpen, setAvatarPickerOpen] = useState(false);
  const [editedAddress, setEditedAddress] = useState(null);
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const addressPanel = useRef(null);
  const structuredAddress = normalizeDeliveryAddress(deliveryAddress);
  const address = structuredAddress ? deliveryAddressText(structuredAddress)
    : typeof deliveryAddress === 'string' ? deliveryAddress : customer.address;
  const email = customer.email ?? '';
  const domainStart = email.lastIndexOf('@');

  async function saveProfile(event) {
    event.preventDefault();
    if (saving) return;
    setFeedback(null);
    const form = new FormData(event.currentTarget);
    const name = form.get('name').trim();
    const phone = form.get('phone').trim();
    if (!name || phone.replace(/\D/g, '').length < 10) {
      setFeedback({ error: true, message: 'Informe seu nome e um telefone com DDD.' });
      return;
    }
    const fields = { name, phone };
    if (editedAddress) {
      const normalized = normalizeDeliveryAddress(editedAddress);
      const started = Object.values(editedAddress).some(value => typeof value === 'string' ? value.trim() : value);
      if (started && !normalized) {
        addressPanel.current.open = true;
        setFeedback({ error: true, message: 'Confira a rua, o número, o bairro, a cidade, a UF e o CEP informado.' });
        return;
      }
      fields.address = normalized ? deliveryAddressText(normalized) : '';
      fields.deliveryAddress = normalized;
    }
    setSaving(true);
    try {
      await updateProfile(fields);
      setEditedAddress(null);
      setFeedback({ message: 'Perfil atualizado.' });
    } catch (failure) {
      setFeedback({ error: true, message: failure.message });
    } finally { setSaving(false); }
  }

  async function leave() {
    try {
      await signOut();
      go('delivery');
    } catch (failure) { tell(failure.message); }
  }

  return <div className="profile-layout">
    <section className="profile-identity-panel panel" aria-labelledby="profile-customer-name">
      <div className="profile-identity-banner">
        <CustomerAvatar customer={customer} version={avatarVersion} decorative />
        <div>
          <h2 id="profile-customer-name">{customer.name || 'Conta de cliente'}</h2>
          {email && <p>{domainStart > 0
            ? <>{email.slice(0, domainStart)}<wbr />{email.slice(domainStart)}</>
            : email}</p>}
          {customer.code && <span className="profile-code">Meu ID <strong>{customer.code}</strong></span>}
        </div>
      </div>
      <div className="profile-avatar-actions">
        <AvatarUpload customer={customer} onSaved={async () => {
          await updateProfile({ avatar: 'photo' });
          setAvatarVersion(version => version + 1);
        }} />
        <button className="button outline" type="button" onClick={() => setAvatarPickerOpen(true)}>
          <UserCircle size={18} aria-hidden="true" /> Escolher avatar
        </button>
      </div>
    </section>
    <div className="profile-main">
      <form className="profile-form" onSubmit={saveProfile}>
        <section className="panel profile-data" aria-labelledby="profile-data-title">
          <h2 id="profile-data-title">Dados pessoais</h2>
          <div className="profile-data-fields">
            <label>Nome completo<input name="name" defaultValue={customer.name} autoComplete="name" required /></label>
            <label>Telefone com DDD<input name="phone" type="tel" defaultValue={customer.phone} autoComplete="tel" required /></label>
          </div>
        </section>
        <details className="panel profile-address" ref={addressPanel} onInvalidCapture={() => { addressPanel.current.open = true; }}>
          <summary>
            <MapPin size={22} aria-hidden="true" />
            <span><strong>Endereço de entrega</strong><small>{address || 'Nenhum endereço salvo'}</small></span>
            <CaretDown size={18} aria-hidden="true" />
          </summary>
          <DeliveryAddressFields value={editedAddress ?? addressDraft(deliveryAddress)}
            onChange={update => setEditedAddress(previous => update(previous ?? addressDraft(deliveryAddress)))} />
        </details>
        <div className="profile-save">
          <button className="button primary" disabled={saving}>{saving ? 'Salvando…' : 'Salvar perfil'}</button>
          {feedback && <p className={feedback.error ? 'error' : 'muted'} role={feedback.error ? 'alert' : 'status'}>{feedback.message}</p>}
        </div>
      </form>
      <Suspense><ProfilePartners initialAccount={data.myPartner} customerId={customer.id} /></Suspense>
      <MarketingPreferences customer={customer} save={saveMarketingPreferences} />
      <footer className="profile-footer">
        <button type="button" className="button outline" onClick={leave}><SignOut size={18} aria-hidden="true" /> Sair da conta</button>
      </footer>
    </div>
    {avatarPickerOpen && <AvatarPicker customer={customer} close={() => setAvatarPickerOpen(false)}
      onChoose={avatar => updateProfile({ avatar })} />}
  </div>;
}

export function Profile() {
  const { customer } = useShop();
  return <section className="profile-page" aria-labelledby="profile-heading">
    <h1 id="profile-heading">Meu perfil</h1>
    {customer ? <CustomerProfile key={customer.id} customer={customer} /> : <div className="panel profile-guest">
      <p>Acesse sua conta para consultar seus pedidos e editar seus dados.</p>
      <div className="row actions"><a className="button primary" href={href('login')}>Entrar</a>
        <a className="button outline" href={href('signup')}>Criar conta</a></div>
    </div>}
  </section>;
}
