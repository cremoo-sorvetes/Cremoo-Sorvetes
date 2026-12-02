import React, { useEffect, useState } from 'react';
import { Camera, User } from '@phosphor-icons/react';
import { supabase } from './cloud-client';
import { photoTypes, resizePhoto } from './image-upload';

const bucket = () => supabase.storage.from('cremoo-avatars');
const path = id => id + '/avatar.jpg';

export function CustomerAvatar({ customer, version = 0 }) {
  const [photo, setPhoto] = useState(null);
  const id = customer?.id;
  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    let url;
    bucket().download(path(id), {}, { signal: controller.signal, cache: 'no-store' }).then(({ data }) => {
      if (!data || controller.signal.aborted) return;
      url = URL.createObjectURL(data);
      setPhoto({ id, version, url });
    }).catch(() => {});
    return () => {
      controller.abort();
      if (url) URL.revokeObjectURL(url);
    };
  }, [id, version]);

  const initials = customer?.name.trim().split(/\s+/).slice(0, 2).map(word => Array.from(word)[0]).join('').toUpperCase();
  return <span className="profile-avatar">
    {photo?.id === id && photo?.version === version ? <img src={photo.url} alt="Foto de perfil" />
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
      onSaved();
      setState({ saving: false, message: 'Foto salva.' });
    } catch (error) {
      setState({ saving: false, error: error instanceof DOMException ? 'Não foi possível abrir a imagem.' : error.message });
    }
  }
  return <div className="avatar-upload">
    <label className="button outline">
      <Camera size={18} aria-hidden="true" />
      {state.saving ? 'Salvando foto…' : 'Adicionar ou trocar foto'}
      <input className="sr-only" type="file" accept={photoTypes.join(',')} onChange={upload} disabled={state.saving} />
    </label>
    {state.error && <small className="error" role="alert">{state.error}</small>}
    {state.message && <small className="muted" role="status">{state.message}</small>}
  </div>;
}
