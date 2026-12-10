import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ArrowRight } from '@phosphor-icons/react';
import { Brand } from './ui';

const stallTimeout = 12000;

export function LoadingScreen({ settings, onComplete, interactive = false, staticOnly = false, exiting = false, onExitComplete }) {
  const screenRef = useRef(null);
  const videoRef = useRef(null);
  const startRef = useRef(null);
  const [hasFrame, setHasFrame] = useState(false);
  const [failed, setFailed] = useState(false);
  const [started, setStarted] = useState(false);

  useLayoutEffect(() => {
    if (!exiting) return;
    const screen = screenRef.current;
    if (!screen.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      onExitComplete();
      return;
    }
    let animation;
    // Give the browser a frame with the loaded page under the stationary cover.
    let frame = requestAnimationFrame(() => {
      frame = requestAnimationFrame(() => {
        animation = screen.animate([{ transform: 'translateY(0)' }, { transform: 'translateY(-100%)' }], {
          duration: 680, easing: 'cubic-bezier(.42, 0, .38, 1)', fill: 'forwards'
        });
        void animation.finished.then(onExitComplete, () => {});
      });
    });
    return () => {
      cancelAnimationFrame(frame);
      animation?.cancel();
    };
  }, [exiting, onExitComplete]);

  useEffect(() => {
    if (staticOnly) return;
    const video = videoRef.current;
    const controller = new AbortController();
    const { signal } = controller;
    let timer;
    let lastTime = 0;
    let soundBlocked = false;
    let playbackRequested = false;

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

    function startPlayback() {
      if (playbackRequested) return;
      playbackRequested = true;
      setStarted(true);
      watchProgress();
      playWithSound();
    }

    video.addEventListener('timeupdate', () => {
      if (!playbackRequested || video.currentTime === lastTime) return;
      lastTime = video.currentTime;
      watchProgress();
    }, { signal });
    video.addEventListener('ended', finish, { signal });
    video.addEventListener('error', () => {
      if (playbackRequested) mediaFailed();
    }, { signal });
    window.addEventListener('click', useInteraction, { signal });
    window.addEventListener('keydown', useInteraction, { signal });
    startRef.current = startPlayback;
    if (!interactive) {
      video.defaultMuted = true;
      startPlayback();
    }

    return () => {
      startRef.current = null;
      cleanup();
      if (!video.paused) video.pause();
    };
  }, [interactive, onComplete, staticOnly]);

  return <main ref={screenRef} id={exiting ? undefined : 'content'} aria-hidden={exiting || undefined}
    className={exiting ? 'shop-loading shop-loading-exit' : 'shop-loading'}>
    <div className="shop-loading-frame">
      {!staticOnly && !failed && <video className="shop-loading-video"
        ref={videoRef} src="/art/mooberry/intro.mp4?v=2" width="1280" height="720"
        autoPlay={!interactive} muted={!interactive} playsInline preload={interactive && !started ? 'metadata' : 'auto'}
        disablePictureInPicture disableRemotePlayback aria-hidden="true"
        onPlaying={() => setHasFrame(true)} />}
      {!hasFrame && !failed && <div className="shop-loading-placeholder">
        <Brand settings={settings} linked={false} />
      </div>}
    </div>
    <div className={interactive ? 'shop-loading-action' : undefined}>
      {interactive && !started
        ? <button className="button primary" type="button" onClick={() => startRef.current?.()}>
          Abra a felicidade <ArrowRight size={20} aria-hidden="true" />
        </button>
        : <p className="shop-loading-feedback" role="status">Carregando a MooBerry…</p>}
    </div>
  </main>;
}
