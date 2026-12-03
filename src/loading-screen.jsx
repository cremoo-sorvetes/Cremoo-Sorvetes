import React, { useEffect, useRef, useState } from 'react';
import { Brand } from './ui';

const stallTimeout = 12000;
const videoStartTimeout = 2500;
const introDuration = 3920;

function AnimatedIntro({ settings, onComplete }) {
  const [ready, setReady] = useState(false);

  useEffect(() => {
    const timeout = window.setTimeout(onComplete, ready ? introDuration : stallTimeout);
    return () => window.clearTimeout(timeout);
  }, [ready, onComplete]);

  return <>
    <img className="shop-loading-image" src="/art/carregamento-cremoo.webp" width="1920" height="1080"
      alt="" draggable="false" onLoad={() => setReady(true)} onError={onComplete} />
    {!ready && <LoadingLogo settings={settings} />}
  </>;
}

function LoadingLogo({ settings }) {
  return <div className="shop-loading-placeholder"><Brand settings={settings} linked={false} /></div>;
}

export function LoadingScreen({ settings, onComplete }) {
  const videoRef = useRef(null);
  const [hasFrame, setHasFrame] = useState(false);
  const [useImage, setUseImage] = useState(false);

  useEffect(() => {
    if (useImage) return;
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

    function showAnimatedImage() {
      cleanup();
      video.pause();
      setUseImage(true);
    }

    function watchProgress(delay = stallTimeout) {
      clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (document.hidden && !video.error) watchProgress(delay);
        else showAnimatedImage();
      }, delay);
    }

    function playMuted() {
      video.muted = true;
      void video.play().catch(() => {
        if (!signal.aborted) showAnimatedImage();
      });
    }

    function playWithSound() {
      video.muted = false;
      void video.play().catch(error => {
        if (signal.aborted) return;
        if (!['NotAllowedError', 'AbortError'].includes(error.name)) return showAnimatedImage();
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
    video.addEventListener('error', showAnimatedImage, { signal });
    window.addEventListener('click', useInteraction, { signal });
    window.addEventListener('keydown', useInteraction, { signal });
    video.defaultMuted = true;
    watchProgress(videoStartTimeout);
    playWithSound();

    return () => {
      cleanup();
      if (!video.paused) video.pause();
    };
  }, [onComplete, useImage]);

  return <main id="content" className="shop-loading">
    <div className="shop-loading-frame">
      {useImage ? <AnimatedIntro settings={settings} onComplete={onComplete} /> : <>
        <video className="shop-loading-video"
        ref={videoRef} src="/art/carregamento-cremoo.mp4" width="1920" height="1080"
        autoPlay muted playsInline preload="auto" disablePictureInPicture disableRemotePlayback aria-hidden="true"
        onPlaying={() => setHasFrame(true)} />
        {!hasFrame && <LoadingLogo settings={settings} />}
      </>}
    </div>
    <p className="shop-loading-feedback" role="status">Carregando a Cremoo…</p>
  </main>;
}
