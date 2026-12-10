export const profileAvatars = [
  { id: 'morango', label: 'Morango' },
  { id: 'chocolate', label: 'Chocolate' },
  { id: 'baunilha', label: 'Vaquinha MooBerry' },
  { id: 'pistache', label: 'Açaí' }
];

export const findProfileAvatar = id => profileAvatars.find(avatar => avatar.id === id);
export const profileAvatarUrl = id => '/art/avatars/' + id + '.webp';
