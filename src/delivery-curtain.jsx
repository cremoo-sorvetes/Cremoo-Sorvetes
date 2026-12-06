import React, { useLayoutEffect, useRef } from 'react';
import { Brand, href } from './ui';

export function DeliveryCurtain({ closed, settings }) {
  const curtain = useRef(null);
  const initialized = useRef(false);

  useLayoutEffect(() => {
    const dialog = curtain.current;
    const firstView = !initialized.current;
    initialized.current = true;
    if (!closed && !dialog.open) return;
    if (closed && !dialog.open) dialog.showModal();

    const target = closed ? 'translateY(0)' : 'translateY(100%)';
    if (firstView || !dialog.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      dialog.style.transform = target;
      if (!closed) dialog.close();
      return;
    }
    const from = dialog.style.transform || 'translateY(100%)';
    const animation = dialog.animate([{ transform: from }, { transform: target }], {
      duration: 680, easing: 'cubic-bezier(.42, 0, .38, 1)', fill: 'forwards'
    });
    void animation.finished.then(() => {
      dialog.style.transform = target;
      animation.cancel();
      if (!closed) dialog.close();
    }, () => {});
    return () => {
      if (animation.playState !== 'idle') {
        dialog.style.transform = getComputedStyle(dialog).transform;
        animation.cancel();
      }
    };
  }, [closed]);

  return <dialog className="delivery-curtain" ref={curtain} aria-labelledby="delivery-closed-title"
    aria-describedby="delivery-closed-description" onCancel={event => event.preventDefault()}>
    <div className="delivery-curtain-content">
      <Brand settings={settings} linked={false} />
      <h1 id="delivery-closed-title">Delivery fechado</h1>
      <p id="delivery-closed-description">O cardápio volta automaticamente assim que a loja reabrir.</p>
      <a className="button outline" href={href('history')}>Meus pedidos</a>
    </div>
  </dialog>;
}
