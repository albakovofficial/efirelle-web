"use client";

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from "react";
import styles from "./HlsVideo.module.css";

export interface HlsVideoHandle {
  /** Вернуться к прямому эфиру после паузы. */
  jumpToLive: () => void;
  element: HTMLVideoElement | null;
}

interface HlsVideoProps {
  src: string;
  muted: boolean;
  paused?: boolean;
  /** Автор пропал: держим последний кадр и не дёргаем сервер; вернулся — поток подключается на месте, без чёрного экрана. */
  frozen?: boolean;
  label: string;
  /** Поток пропал (эфир закончился или сеть) — родитель решает, что показать. */
  onStatusChange?: (status: "loading" | "playing" | "error" | "unsupported") => void;
  /** Почему поток не читается (код ошибки плеера) — мелко под сообщением, чтобы было что прислать в поддержку. */
  onErrorDetail?: (detail: string) => void;
}

/** Попыток переподключиться к потоку — с паузой до 5 секунд это около полутора минут. */
const MAX_NETWORK_RETRIES = 20;
/** Сколько раз подряд пересоздать плеер с нуля, если поток не читается (медиасервер перезапустился, эфир начался заново). */
const MAX_RESTARTS = 6;

/**
 * Видео прямого эфира по HLS. Safari и iOS играют HLS сами,
 * остальным браузерам поток подаёт hls.js (подгружается только когда нужен).
 */
export const HlsVideo = forwardRef<HlsVideoHandle, HlsVideoProps>(function HlsVideo(
  { src, muted, paused = false, frozen = false, label, onStatusChange, onErrorDetail },
  ref,
) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const liveEdgeRef = useRef<() => number | null>(() => null);
  const [status, setStatus] = useState<"loading" | "playing" | "error" | "unsupported">("loading");
  /** Подключиться к потоку заново, не убирая с экрана последний кадр. */
  const reloadRef = useRef<() => void>(() => {});
  const stopRef = useRef<() => void>(() => {});
  const frozenRef = useRef(frozen);
  /** Плеер пересоздаётся с нуля, когда поток перестал читаться; счётчик сбрасывается, как только видео пошло. */
  const [attempt, setAttempt] = useState(0);
  const restartsRef = useRef(0);
  const errorDetailRef = useRef("");
  const onErrorDetailRef = useRef(onErrorDetail);
  onErrorDetailRef.current = onErrorDetail;

  useImperativeHandle(ref, () => ({
    get element() {
      return videoRef.current;
    },
    jumpToLive() {
      const video = videoRef.current;
      if (!video) return;
      const edge = liveEdgeRef.current() ?? (video.seekable.length > 0 ? video.seekable.end(video.seekable.length - 1) : null);
      if (edge !== null) video.currentTime = Math.max(0, edge - 1);
      void video.play().catch(() => undefined);
    },
  }));

  useEffect(() => onStatusChange?.(status), [status, onStatusChange]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    let destroyed = false;
    let cleanup = () => {};
    setStatus("loading");

    const onPlaying = () => {
      restartsRef.current = 0;
      setStatus("playing");
    };
    /** Последняя попытка: пересоздать плеер с нуля; не помогло несколько раз подряд — показываем ошибку. */
    const restart = () => {
      if (destroyed) return;
      if (restartsRef.current >= MAX_RESTARTS) {
        onErrorDetailRef.current?.(errorDetailRef.current);
        setStatus("error");
        return;
      }
      restartsRef.current += 1;
      setTimeout(() => {
        if (!destroyed) setAttempt((value) => value + 1);
      }, Math.min(1500 * restartsRef.current, 6000));
    };
    video.addEventListener("playing", onPlaying);

    if (video.canPlayType("application/vnd.apple.mpegurl")) {
      const onError = () => {
        const error = video.error;
        errorDetailRef.current = error ? `media ${error.code}${error.message ? `: ${error.message}` : ""}` : "media";
        if (!frozenRef.current) restart();
      };
      video.addEventListener("error", onError);
      video.src = src;
      reloadRef.current = () => {
        video.src = src;
        void video.play().catch(() => undefined);
      };
      stopRef.current = () => video.pause();
      cleanup = () => {
        reloadRef.current = () => {};
        stopRef.current = () => {};
        video.removeEventListener("error", onError);
        video.removeAttribute("src");
        video.load();
      };
    } else {
      void import("hls.js").then(({ default: Hls }) => {
        if (destroyed) return;
        if (!Hls.isSupported()) {
          setStatus("error");
          return;
        }
        const hls = new Hls({ lowLatencyMode: true, liveSyncDurationCount: 3 });
        liveEdgeRef.current = () => hls.liveSyncPosition ?? null;
        // Эфир только начался или сеть мигнула: плейлиста ещё нет или он не догрузился — пробуем снова
        // с растущей паузой около минуты, пока на экране «Подключаемся к эфиру…».
        let networkRetries = 0;
        let mediaRecoveries = 0;
        hls.on(Hls.Events.ERROR, (_event, data) => {
          if (data.details === Hls.ErrorDetails.MANIFEST_INCOMPATIBLE_CODECS_ERROR || data.details === Hls.ErrorDetails.BUFFER_INCOMPATIBLE_CODECS_ERROR) {
            setStatus("unsupported");
            return;
          }
          if (!data.fatal || frozenRef.current) return;
          errorDetailRef.current = [data.details, data.error?.message, data.response?.code].filter(Boolean).join(" · ");
          if (data.type === Hls.ErrorTypes.NETWORK_ERROR && networkRetries < MAX_NETWORK_RETRIES) {
            networkRetries += 1;
            const manifestFailed =
              data.details === Hls.ErrorDetails.MANIFEST_LOAD_ERROR ||
              data.details === Hls.ErrorDetails.MANIFEST_LOAD_TIMEOUT ||
              data.details === Hls.ErrorDetails.MANIFEST_PARSING_ERROR ||
              data.details === Hls.ErrorDetails.LEVEL_LOAD_ERROR;
            setTimeout(() => {
              if (destroyed) return;
              // Плейлист не загрузился — грузим его заново; иначе продолжаем с того же места.
              if (manifestFailed) hls.loadSource(src);
              else hls.startLoad();
            }, Math.min(1000 * networkRetries, 5000));
          } else if (data.type === Hls.ErrorTypes.MEDIA_ERROR && mediaRecoveries < 3) {
            mediaRecoveries += 1;
            if (mediaRecoveries === 2) hls.swapAudioCodec();
            hls.recoverMediaError();
          } else {
            hls.stopLoad();
            restart();
          }
        });
        hls.on(Hls.Events.FRAG_LOADED, () => {
          networkRetries = 0;
          mediaRecoveries = 0;
        });
        hls.loadSource(src);
        hls.attachMedia(video);
        if (frozenRef.current) hls.stopLoad();
        reloadRef.current = () => {
          networkRetries = 0;
          mediaRecoveries = 0;
          // Медиасервер начал поток заново — свежий плейлист с живого края.
          hls.loadSource(src);
          hls.startLoad(-1);
          void video.play().catch(() => undefined);
        };
        stopRef.current = () => {
          hls.stopLoad();
          video.pause();
        };
        cleanup = () => {
          reloadRef.current = () => {};
          stopRef.current = () => {};
          liveEdgeRef.current = () => null;
          hls.destroy();
        };
      });
    }

    return () => {
      destroyed = true;
      video.removeEventListener("playing", onPlaying);
      cleanup();
    };
  }, [src, attempt]);

  // Автор пропал — замираем на последнем кадре; вернулся — продолжаем с живого края.
  useEffect(() => {
    if (frozenRef.current === frozen) return;
    frozenRef.current = frozen;
    if (frozen) stopRef.current();
    else {
      setStatus("loading");
      reloadRef.current();
    }
  }, [frozen]);

  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    // Браузеры разрешают автозапуск только без звука; если звук включён и запуск запрещён — пробуем без него.
    if (paused || frozenRef.current) video.pause();
    else void video.play().catch(() => {
      if (!video.muted) {
        video.muted = true;
        void video.play().catch(() => undefined);
      }
    });
  }, [paused, src, attempt]);

  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = muted;
  }, [muted]);

  return <video ref={videoRef} className={styles.video} data-state={status} playsInline autoPlay muted={muted} aria-label={label} />;
});
