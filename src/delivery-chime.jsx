import { useEffect, useRef } from 'react';
import { isDelivery, isPendingDelivery, visibleToStore } from './store';
import { useShop } from './ui';

function playChime(context) {
  const start = context.currentTime;
  [660, 880].forEach((frequency, index) => {
    const time = start + index * 0.14;
    const tone = context.createOscillator();
    const volume = context.createGain();
    tone.frequency.value = frequency;
    volume.gain.setValueAtTime(0, time);
    volume.gain.linearRampToValueAtTime(0.12, time + 0.025);
    volume.gain.exponentialRampToValueAtTime(0.001, time + 0.2);
    tone.connect(volume);
    volume.connect(context.destination);
    tone.start(time);
    tone.stop(time + 0.21);
  });
}

export function DeliveryChime() {
  const { data } = useShop();
  const audio = useRef(null);
  const seen = useRef(new Set(data.orders.filter(order => isDelivery(order) && visibleToStore(order)).map(order => order.id)));

  useEffect(() => {
    if (!window.AudioContext) return;
    function enable() {
      audio.current ??= new window.AudioContext();
      if (audio.current.state === 'suspended') audio.current.resume().catch(() => {});
    }
    window.addEventListener('pointerdown', enable);
    window.addEventListener('keydown', enable);
    return () => {
      window.removeEventListener('pointerdown', enable);
      window.removeEventListener('keydown', enable);
      audio.current?.close().catch(() => {});
      audio.current = null;
    };
  }, []);

  useEffect(() => {
    let hasNewDelivery = false;
    for (const order of data.orders) {
      if (!isDelivery(order) || !visibleToStore(order) || seen.current.has(order.id)) continue;
      seen.current.add(order.id);
      if (isPendingDelivery(order)) hasNewDelivery = true;
    }
    if (hasNewDelivery && audio.current?.state === 'running') playChime(audio.current);
  }, [data.orders]);

  return null;
}
