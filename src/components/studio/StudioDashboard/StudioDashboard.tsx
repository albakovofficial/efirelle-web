"use client";

import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { ChatPanel } from "@/components/chat/ChatPanel/ChatPanel";
import { Button } from "@/components/ui/Button/Button";
import { Thumbnail } from "@/components/ui/Thumbnail/Thumbnail";
import { Player } from "@/components/watch/Player/Player";
import { useWatchRoom } from "@/components/watch/WatchRoom/WatchRoom";
import { api, ApiError } from "@/lib/api-client";
import { formatDuration, formatNumber } from "@/lib/format";
import { channelHref } from "@/lib/routes";
import { useElapsedSeconds } from "@/lib/useElapsedSeconds";
import type { Category, Studio } from "@/types";
import { ModerationCard } from "../ModerationCard/ModerationCard";
import { AppearanceCard, EmotesCard, ScheduleStudioCard } from "../StudioChannelCards";
import { BansCard, IngestCard, LiveToolsCard, PredictionCardStudio, RecordingsCard, SettingsCard } from "../StudioPanel";
import { ActivityLog } from "./ActivityLog";
import styles from "./StudioDashboard.module.css";

type Tab = "about" | "obs" | "actions" | "moderation" | "channel";

const TABS: { id: Tab; label: string }[] = [
  { id: "about", label: "Об эфире" },
  { id: "obs", label: "Подключение OBS" },
  { id: "actions", label: "Быстрые действия" },
  { id: "moderation", label: "Модерация" },
  { id: "channel", label: "Оформление" },
];

/**
 * Управление трансляцией (вариант B): сверху статус и счётчики, слева крупный эфир и вкладки,
 * справа журнал действий и чат. Работает внутри комнаты своего канала (WatchRoomProvider) —
 * зрители, пауза и чат обновляются в реальном времени.
 */
export function StudioDashboard({ studio, categories }: { studio: Studio; categories: Category[] }) {
  const router = useRouter();
  const refresh = () => router.refresh();
  const { watch, viewers, authorAway } = useWatchRoom();
  const stream = watch.stream;
  const [tab, setTab] = useState<Tab>(stream ? "about" : "obs");
  const [newFollowers, setNewFollowers] = useState(0);
  const [endError, setEndError] = useState<string | null>(null);
  const onNewFollowers = useCallback((count: number) => setNewFollowers(count), []);
  const elapsed = (stream?.durationSeconds ?? 0) + useElapsedSeconds(stream?.id);

  async function endStream() {
    setEndError(null);
    try {
      await api.endStream();
      refresh();
    } catch (error) {
      setEndError(error instanceof ApiError ? error.message : "Не получилось завершить эфир");
    }
  }

  return (
    <div className={styles.dashboard}>
      <header className={styles.top}>
        <h1 className={styles.title}>Управление трансляцией</h1>
        <span className={`${styles.status} ${stream ? (authorAway ? styles.statusPaused : styles.statusLive) : ""}`}>
          <span className={styles.statusDot} aria-hidden="true" />
          {stream ? (authorAway ? "Пауза — ждём сигнал" : `В эфире ${formatDuration(elapsed)}`) : "Не в сети"}
        </span>
        <span className={styles.topActions}>
          <Button href={channelHref(studio.channel.slug)}>Открыть мой канал</Button>
          <Button href="/studio/stats" icon="chart">
            Статистика
          </Button>
          {stream && (
            <Button variant="dark" className={styles.endButton} onClick={endStream}>
              Завершить эфир
            </Button>
          )}
        </span>
      </header>
      {endError && <p className={styles.endError} role="alert">{endError}</p>}

      <div className={styles.columns}>
        <div className={styles.main}>
          <div className={styles.stats}>
            <Stat label="Сессия" value={stream ? formatDuration(elapsed) : "—"} accent={stream ? "live" : undefined} />
            <Stat label="Зрителей" value={stream ? String(viewers) : "—"} />
            <Stat label="Подписчиков" value={formatNumber(studio.channel.followers)} />
            <Stat label="Новых за эфир" value={stream ? `+${newFollowers}` : "—"} accent={newFollowers > 0 ? "good" : undefined} />
          </div>

          {stream ? (
            <Player stream={stream} viewers={viewers} canClip authorAway={authorAway} />
          ) : (
            <div className={styles.offline}>
              <Thumbnail tone={studio.channel.tone} radius="xl">
                <span className={styles.offlineText}>
                  <strong>Вы не в эфире</strong>
                  <span>Начните трансляцию в OBS или в приложении — эфир появится здесь сам</span>
                  <Button variant="dark" onClick={() => setTab("obs")}>
                    Как подключить OBS
                  </Button>
                </span>
              </Thumbnail>
            </div>
          )}

          <nav className={styles.tabs} role="tablist" aria-label="Разделы студии">
            {TABS.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={tab === item.id}
                className={`${styles.tab} ${tab === item.id ? styles.tabActive : ""}`}
                onClick={() => setTab(item.id)}
              >
                {item.label}
              </button>
            ))}
          </nav>

          <div key={tab} className={styles.tabContent} role="tabpanel">
            {tab === "about" && (
              <>
                <SettingsCard settings={studio.settings} categories={categories} onSaved={refresh} />
                <RecordingsCard initial={studio.saveRecordings} />
              </>
            )}
            {tab === "obs" && <IngestCard ingest={studio.ingest} />}
            {tab === "actions" && (
              <>
                <PredictionCardStudio studio={studio} onChange={refresh} />
                {stream ? <LiveToolsCard /> : <p className={styles.hint}>Моменты и рейд доступны во время эфира</p>}
              </>
            )}
            {tab === "moderation" && (
              <>
                <ModerationCard initial={studio.moderation} />
                <BansCard bans={studio.bans} onChange={refresh} />
              </>
            )}
            {tab === "channel" && (
              <>
                <AppearanceCard studio={studio} onChange={refresh} />
                <ScheduleStudioCard studio={studio} categories={categories} onChange={refresh} />
                <EmotesCard studio={studio} onChange={refresh} />
              </>
            )}
          </div>
        </div>

        <aside className={styles.side}>
          <ActivityLog onNewFollowers={onNewFollowers} />
          <div className={styles.chat}>
            <ChatPanel />
          </div>
        </aside>
      </div>
    </div>
  );
}

function Stat({ label, value, accent }: { label: string; value: string; accent?: "live" | "good" }) {
  return (
    <div className={styles.stat}>
      <span className={`${styles.statValue} ${accent ? styles[accent] : ""}`}>{value}</span>
      <span className={styles.statLabel}>{label}</span>
    </div>
  );
}
