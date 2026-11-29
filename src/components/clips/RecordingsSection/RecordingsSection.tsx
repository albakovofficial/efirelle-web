"use client";

import { useEffect, useRef, useState } from "react";
import { ClipCard } from "@/components/clips/ClipCard/ClipCard";
import { AutoGrid } from "@/components/ui/AutoGrid/AutoGrid";
import { api } from "@/lib/api-client";
import { Section } from "@/components/ui/Section/Section";
import { formatDuration, formatScheduleDate } from "@/lib/format";
import type { Clip, Recording } from "@/types";
import styles from "./RecordingsSection.module.css";

/** Как часто запоминать место просмотра, секунд. */
const SAVE_EVERY_SECONDS = 15;
/** Ближе к концу запись считается досмотренной — начинаем с начала. */
const FINISHED_TAIL_SECONDS = 30;

/**
 * Записи прошлых эфиров (смотрятся здесь же, с места остановки) и клипы канала.
 * Ссылка «Продолжить просмотр» с главной открывает нужную запись (?recording=<id>).
 */
export function RecordingsSection({
  recordings: initialRecordings,
  clips,
  canDelete = false,
}: {
  recordings: Recording[];
  clips: Clip[];
  /** Автор канала: у записей кнопка «Удалить». */
  canDelete?: boolean;
}) {
  const [recordings, setRecordings] = useState(initialRecordings);
  const [playing, setPlaying] = useState<Recording | null>(null);
  const [deleting, setDeleting] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setRecordings(initialRecordings), [initialRecordings]);

  async function remove(recording: Recording) {
    if (!window.confirm(`Удалить запись «${recording.title}»? Зрители больше не смогут её посмотреть.`)) return;
    setDeleting(recording.id);
    try {
      await api.deleteRecording(recording.id);
      setRecordings((list) => list.filter((item) => item.id !== recording.id));
      if (playing?.id === recording.id) setPlaying(null);
      setError(null);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Не удалось удалить запись");
    } finally {
      setDeleting(null);
    }
  }
  const lastSaved = useRef(0);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("recording");
    const target = recordings.find((recording) => recording.id === id);
    if (target) setPlaying(target);
  }, [recordings]);

  function save(recording: Recording, seconds: number) {
    lastSaved.current = seconds;
    // Гостю сервер ответит отказом — место просто не запомнится.
    api.saveProgress(recording.id, seconds).catch(() => undefined);
  }

  return (
    <>
      {clips.length > 0 && (
        <Section id="clips" title="Клипы" subtitle="Лучшие моменты, которые сохранили зрители" size="sm">
          <AutoGrid min={220} gap={16}>
            {clips.map((clip) => (
              <ClipCard key={clip.id} clip={clip} />
            ))}
          </AutoGrid>
        </Section>
      )}
      {(recordings.length > 0 || error) && (
        <Section id="recordings" title="Записи эфиров" subtitle="Хранятся 3 дня после эфира" size="sm">
          {playing && (
            <div className={styles.player}>
              <video
                key={playing.id}
                src={playing.url}
                controls
                /* Записи смотрят здесь: без «Скачать» в меню плеера и по правой кнопке. */
                controlsList="nodownload"
                onContextMenu={(event) => event.preventDefault()}
                autoPlay
                playsInline
                className={styles.video}
                onLoadedMetadata={(event) => {
                  if (playing.progressSeconds > 0 && playing.progressSeconds < playing.durationSeconds - FINISHED_TAIL_SECONDS) {
                    event.currentTarget.currentTime = playing.progressSeconds;
                  }
                }}
                onTimeUpdate={(event) => {
                  const seconds = Math.floor(event.currentTarget.currentTime);
                  if (Math.abs(seconds - lastSaved.current) >= SAVE_EVERY_SECONDS) save(playing, seconds);
                }}
                onPause={(event) => save(playing, Math.floor(event.currentTarget.currentTime))}
              />
              <p className={styles.playingTitle}>{playing.title}</p>
            </div>
          )}
          <ul className={styles.list}>
            {recordings.map((recording) => (
              <li key={recording.id} className={styles.item}>
                <button
                  type="button"
                  className={`${styles.row} ${playing?.id === recording.id ? styles.active : ""}`}
                  aria-pressed={playing?.id === recording.id}
                  onClick={() => setPlaying(recording)}
                >
                  <span className={styles.play} aria-hidden="true">▶</span>
                  <span className={styles.text}>
                    <strong>{recording.title}</strong>
                    <span>
                      {formatScheduleDate(recording.startedAt)} · {formatDuration(recording.durationSeconds)} · {recording.category}
                    </span>
                  </span>
                </button>
                {canDelete && (
                  <button
                    type="button"
                    className={styles.delete}
                    onClick={() => void remove(recording)}
                    disabled={deleting === recording.id}
                    aria-label={`Удалить запись «${recording.title}»`}
                  >
                    {deleting === recording.id ? "Удаляем…" : "Удалить"}
                  </button>
                )}
              </li>
            ))}
          </ul>
          {error && <p role="alert" className={styles.error}>{error}</p>}
        </Section>
      )}
    </>
  );
}
