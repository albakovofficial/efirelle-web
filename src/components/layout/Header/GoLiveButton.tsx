"use client";

import { useEffect, useState } from "react";
import { Button } from "@/components/ui/Button/Button";
import { api } from "@/lib/api-client";
import { channelHref } from "@/lib/routes";
import styles from "./GoLiveButton.module.css";

type LiveState = { live: boolean; since: string | null; paused: boolean };
type LiveResponse = LiveState & { seconds: number | null };

/** Как часто спрашивать, не начался ли эфир (в том числе из OBS или приложения). */
const POLL_MS = 10_000;

function clock(seconds: number): string {
  const h = Math.floor(seconds / 3600);
  const m = Math.floor((seconds % 3600) / 60);
  const s = seconds % 60;
  const mm = String(m).padStart(h > 0 ? 2 : 1, "0");
  return h > 0 ? `${h}:${mm}:${String(s).padStart(2, "0")}` : `${mm}:${String(s).padStart(2, "0")}`;
}

/**
 * Кнопка в шапке. Эфира нет — «В эфир» (в студию). Эфир идёт откуда угодно (OBS, приложение) —
 * «В эфире» с пульсирующей точкой и временем, ведёт на свой канал; автор пропал — «Пауза».
 */
export function GoLiveButton({ slug, className }: { slug: string; className?: string }) {
  const [state, setState] = useState<LiveState | null>(null);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let stopped = false;
    const load = () => {
      if (document.visibilityState !== "visible") return;
      api
        .myLive()
        // Начало эфира — по часам этого компьютера: сервер говорит, сколько эфир уже идёт.
        .then((next: LiveResponse) => {
          if (stopped) return;
          const since = next.seconds != null ? new Date(Date.now() - next.seconds * 1000).toISOString() : next.since;
          setState({ live: next.live, since, paused: next.paused });
        })
        .catch(() => undefined);
    };
    load();
    const timer = setInterval(load, POLL_MS);
    document.addEventListener("visibilitychange", load);
    return () => {
      stopped = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", load);
    };
  }, []);

  const live = state?.live && state.since;
  useEffect(() => {
    if (!live) return;
    const tick = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(tick);
  }, [live]);

  if (!live) {
    return (
      <Button href="/studio" variant="dark" className={className}>
        <span className={styles.dot} aria-hidden="true" />
        В эфир
      </Button>
    );
  }

  const seconds = Math.max(0, Math.floor((now - new Date(state.since!).getTime()) / 1000));
  return (
    <Button
      href={channelHref(slug)}
      variant="dark"
      className={`${className ?? ""} ${state.paused ? styles.paused : styles.live}`}
      aria-label={state.paused ? "Эфир на паузе — открыть свой канал" : `Вы в эфире ${clock(seconds)} — открыть свой канал`}
    >
      <span className={`${styles.dot} ${state.paused ? "" : styles.pulse}`} aria-hidden="true" />
      {state.paused ? "Пауза" : "В эфире"}
      <span className={styles.time}>{clock(seconds)}</span>
    </Button>
  );
}
