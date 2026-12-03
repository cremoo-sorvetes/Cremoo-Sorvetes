import React, { useEffect, useRef, useState } from 'react';
import { Brand } from './ui';

const stallTimeout = 12000;

export function LoadingScreen({ settings, onComplete }) {
  const videoRef = useRef(null);
  const [hasFrame, setHasFrame] = useState(false);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    const video = videoRef.current;
    const controller = new AbortController();
    const { signal } = controller;
    let timer;
    let lastTime = 0;
    let soundBlocked = false;

    function cleanup() {
      clearTimeout(timer);
      controller.abort();
    }

    function finish() {
      cleanup();
      onComplete();
    }

    function mediaFailed() {
      setFailed(true);
      finish();
    }

    function watchProgress() {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (document.hidden && !video.error) watchProgress();
        else mediaFailed();
      }, stallTimeout);
    }

    function playMuted() {
      video.muted = true;
      void video.play().catch(error => {
        if (!signal.aborted && !['NotAllowedError', 'AbortError'].includes(error.name)) mediaFailed();
      });
    }

    function playWithSound() {
      video.muted = false;
      void video.play().catch(error => {
        if (signal.aborted) return;
        if (!['NotAllowedError', 'AbortError'].includes(error.name)) return mediaFailed();
        soundBlocked = true;
        playMuted();
      });
    }

    function useInteraction(event) {
      if (!soundBlocked || !event.isTrusted || video.ended) return;
      soundBlocked = false;
      video.currentTime = 0;
      watchProgress();
      playWithSound();
    }

    video.addEventListener('timeupdate', () => {
      if (video.currentTime === lastTime) return;
      lastTime = video.currentTime;
      watchProgress();
    }, { signal });
    video.addEventListener('ended', finish, { signal });
    video.addEventListener('error', mediaFailed, { signal });
    window.addEventListener('click', useInteraction, { signal });
    window.addEventListener('keydown', useInteraction, { signal });
    video.defaultMuted = true;
    watchProgress();
    playWithSound();

    return () => {
      cleanup();
      if (!video.paused) video.pause();
    };
  }, [onComplete]);

  return <main id="content" className="shop-loading">
    <div className="shop-loading-frame">
      {!failed && <video className="shop-loading-video"
        ref={videoRef} src="/art/carregamento-cremoo.mp4" width="1920" height="1080"
        autoPlay muted playsInline preload="auto" disablePictureInPicture disableRemotePlayback aria-hidden="true"
        onPlaying={() => setHasFrame(true)} />}
      {(!hasFrame || failed) && <div className="shop-loading-placeholder">
        <Brand settings={settings} linked={false} />
      </div>}
    </div>
    <p className="shop-loading-feedback" role="status">Carregando a Cremoo…</p>
  </main>;
}
