import React, { useEffect, useRef, useState } from 'react';
import { Camera, Check, User } from '@phosphor-icons/react';
import { cloudRequest, supabase } from './cloud-client';
import { photoTypes, resizePhoto } from './image-upload';
import { findProfileAvatar, profileAvatars, profileAvatarUrl } from './profile-avatars';
import { Dialog } from './ui';

const bucket = () => supabase.storage.from('cremoo-avatars');
const path = id => id + '/avatar.jpg';

export function CustomerAvatar({ customer, version = 0, staff = false, decorative = false }) {
  const [photo, setPhoto] = useState(null);
  const [visible, setVisible] = useState(!staff);
  const avatarRef = useRef(null);
  const id = customer?.id;
  const illustrated = findProfileAvatar(customer?.avatar);
  const photoVersion = staff ? customer?.photoVersion : version;

  useEffect(() => {
    if (visible || illustrated || !avatarRef.current) return;
    if (!globalThis.IntersectionObserver) {
      setVisible(true);
      return;
    }
    const observer = new IntersectionObserver(entries => {
      if (entries.some(entry => entry.isIntersecting)) setVisible(true);
    });
    observer.observe(avatarRef.current);
    return () => observer.disconnect();
  }, [illustrated, visible]);

  useEffect(() => {
    if (!visible || !id || illustrated) return;
    const controller = new AbortController();
    let localUrl;
    async function load() {
      try {
        if (staff) {
          const { url } = await cloudRequest('/api/customer-avatar?id=' + encodeURIComponent(id));
          if (url && !controller.signal.aborted) setPhoto({ id, version: photoVersion, url });
          return;
        }
        const { data } = await bucket().download(path(id), {}, { signal: controller.signal, cache: 'no-store' });
        if (!data || controller.signal.aborted) return;
        localUrl = URL.createObjectURL(data);
        setPhoto({ id, version: photoVersion, url: localUrl });
      } catch { /* As iniciais continuam disponíveis sem a foto. */ }
    }
    void load();
    return () => {
      controller.abort();
      if (localUrl) URL.revokeObjectURL(localUrl);
    };
  }, [id, photoVersion, illustrated, visible, staff]);

  const initials = customer?.name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
  return <span className="profile-avatar" ref={avatarRef} aria-hidden={decorative || undefined}>
    {illustrated ? <img src={profileAvatarUrl(illustrated.id)} alt={decorative ? '' : `Avatar de ${illustrated.label}`} />
      : photo && photo.id === id && photo.version === photoVersion ? <img src={photo.url} alt={decorative ? '' : 'Foto de perfil'}
        onError={() => setPhoto(current => current?.url === photo.url ? null : current)} />
      : <span aria-hidden="true">{initials || <User size={28} />}</span>}
  </span>;
}

export function AvatarUpload({ customer, onSaved }) {
  const [state, setState] = useState({ saving: false });
  async function upload(event) {
    const input = event.currentTarget;
    const file = input.files[0];
    input.value = '';
    if (!file || state.saving) return;
    setState({ saving: true });
    try {
      const canvas = await resizePhoto(file);
      const photo = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .85));
      if (!photo) throw new Error('Não foi possível preparar a imagem.');
      const { error } = await bucket().upload(path(customer.id), photo, { upsert: true, contentType: 'image/jpeg', cacheControl: '0' });
      if (error) throw new Error('Não foi possível salvar a foto. Tente novamente.');
      await onSaved();
      setState({ saving: false, message: 'Foto salva.' });
    } catch (error) {
      setState({ saving: false, error: error instanceof DOMException ? 'Não foi possível abrir a imagem.' : error.message });
    }
  }
  return <div className="avatar-upload">
    <label className="button outline">
      <Camera size={18} aria-hidden="true" />
      {state.saving ? 'Salvando foto…' : 'Enviar foto'}
      <input className="sr-only" type="file" accept={photoTypes.join(',')} onChange={upload} disabled={state.saving} />
    </label>
    {state.error && <small className="error" role="alert">{state.error}</small>}
    {state.message && <small className="muted" role="status">{state.message}</small>}
  </div>;
}

export function AvatarPicker({ customer, close, onChoose }) {
  const [availablePhoto, setAvailablePhoto] = useState(false);
  const [choice, setChoice] = useState(customer.avatar);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    bucket().exists(path(customer.id)).then(({ data }) => {
      if (active) setAvailablePhoto(data === true);
    }).catch(() => {});
    return () => { active = false; };
  }, [customer.id]);

  const options = availablePhoto ? [...profileAvatars, { id: 'photo', label: 'Minha foto' }] : profileAvatars;
  const selected = choice ?? (availablePhoto ? 'photo' : undefined);

  async function save(event) {
    event.preventDefault();
    if (!options.some(option => option.id === selected)) return;
    setBusy(true);
    setError('');
    try {
      await onChoose(selected);
      close();
    } catch (failure) {
      setError(failure.message);
    } finally {
      setBusy(false);
    }
  }

  return <Dialog title="Escolher avatar" close={close}>
    <form onSubmit={save}>
      <div className="avatar-grid" role="group" aria-label="Avatares MooBerry">
        {options.map(({ id, label }) => <button type="button" key={id} className="avatar-option" aria-pressed={selected === id}
          disabled={busy} onClick={() => setChoice(id)}>
          {id === 'photo' ? <span className="avatar-option-photo"><Camera size={28} aria-hidden="true" /></span>
            : <img width="72" height="72" src={profileAvatarUrl(id)} alt="" />}
          <span>{label}</span>
          {selected === id && <Check className="avatar-selected-mark" size={16} weight="bold" aria-hidden="true" />}
        </button>)}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      <button className="button primary" disabled={busy || !options.some(option => option.id === selected)}>
        {busy ? 'Salvando…' : 'Salvar avatar'}
      </button>
    </form>
  </Dialog>;
}
