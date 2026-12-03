import React, { useCallback, useEffect, useRef, useState } from 'react';
import { SpeakerHigh } from '@phosphor-icons/react';
import { Brand } from './ui';

export function LoadingScreen({ settings, animate, onComplete }) {
  const videoRef = useRef(null);
  const [hasFrame, setHasFrame] = useState(false);
  const [failed, setFailed] = useState(false);
  const [offerSound, setOfferSound] = useState(false);
  const mediaFailed = useCallback(() => {
    setFailed(true);
    setOfferSound(false);
    onComplete();
  }, [onComplete]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let active = true;
    async function play() {
      try {
        await video.play();
      } catch (error) {
        if (!active) return;
        if (error.name !== 'NotAllowedError') return mediaFailed();
        video.muted = true;
        setOfferSound(true);
        try { await video.play(); }
        catch (failure) { if (active && failure.name !== 'NotAllowedError') mediaFailed(); }
      }
    }
    void play();
    return () => { active = false; };
  }, [animate, mediaFailed]);

  async function enableSound() {
    const video = videoRef.current;
    if (!video) return;
    video.muted = false;
    video.currentTime = 0;
    setOfferSound(false);
    try {
      await video.play();
    } catch (error) {
      if (!video.isConnected) return;
      if (error.name !== 'NotAllowedError') return mediaFailed();
      video.muted = true;
      setOfferSound(true);
      void video.play().catch(() => {});
    }
  }

  return <main id="content" className="shop-loading">
    <div className="shop-loading-frame">
      {(!hasFrame || failed) && <Brand settings={settings} linked={false} />}
      {animate && !failed && <video className="shop-loading-video" data-visible={hasFrame || undefined}
        ref={videoRef} src="/art/carregamento-cremoo.mp4" width="1920" height="1080"
        playsInline preload="auto" disablePictureInPicture disableRemotePlayback aria-hidden="true"
        onPlaying={() => setHasFrame(true)} onError={mediaFailed} onEnded={() => {
          setOfferSound(false);
          onComplete();
        }} />}
    </div>
    <div className="shop-loading-feedback">
      <p role="status">Carregando a Cremoo…</p>
      {offerSound && <button className="button outline" type="button" onClick={enableSound}>
        <SpeakerHigh size={18} aria-hidden="true" /> Ativar som
      </button>}
    </div>
  </main>;
}
