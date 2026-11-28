"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon/Icon";
import { api } from "@/lib/api-client";
import styles from "./StudioDashboard.module.css";

type Item = { kind: string; id: string; who: string | null; text: string | null; at: string };
type Filter = "all" | "follows" | "reports";

const REPORT_REASONS: Record<string, string> = {
  spam: "спам",
  harassment: "оскорбления",
  hate: "ненависть",
  sexual: "непристойное",
  violence: "насилие",
  other: "другое",
};

/** Что за событие: значок, цвет и подпись. */
function describe(item: Item): { icon: "heart" | "scissors" | "flag" | "chart" | "star"; tone: string; title: string; detail: string } {
  switch (item.kind) {
    case "follow":
      return { icon: "heart", tone: "#e5484d", title: "Новый подписчик", detail: item.who ?? "" };
    case "clip":
      return { icon: "scissors", tone: "#22c3e6", title: "Новый клип", detail: `«${item.text ?? ""}»${item.who ? ` · ${item.who}` : ""}` };
    case "report":
      return { icon: "flag", tone: "#f2a25c", title: "Жалоба в чате", detail: `${item.who ?? ""} · ${REPORT_REASONS[item.text ?? ""] ?? item.text ?? ""}` };
    case "predictionEnded":
      return { icon: "chart", tone: "#a98bff", title: "Прогноз завершён", detail: `«${item.text ?? ""}»` };
    case "raid":
      return { icon: "star", tone: "#5b7fff", title: "Рейд", detail: item.text ?? "" };
    default:
      return { icon: "star", tone: "#f0d27a", title: "Момент эфира", detail: item.text ?? "" };
  }
}

function ago(iso: string, now: number): string {
  const minutes = Math.max(0, Math.round((now - new Date(iso).getTime()) / 60_000));
  if (minutes < 1) return "сейчас";
  if (minutes < 60) return `${minutes} мин`;
  const hours = Math.round(minutes / 60);
  return hours < 24 ? `${hours} ч` : `${Math.round(hours / 24)} д`;
}

/** Журнал действий: подписки, клипы, жалобы, прогнозы и моменты, новые сверху. Обновляется раз в 15 секунд. */
export function ActivityLog({ onNewFollowers }: { onNewFollowers?: (count: number) => void }) {
  const [items, setItems] = useState<Item[] | null>(null);
  const [filter, setFilter] = useState<Filter>("all");
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    let stopped = false;
    const load = () =>
      api
        .studioActivity()
        .then((body) => {
          if (stopped) return;
          setItems(body.items);
          setNow(Date.now());
          onNewFollowers?.(body.newFollowers);
        })
        .catch(() => undefined);
    load();
    const timer = setInterval(load, 15_000);
    return () => {
      stopped = true;
      clearInterval(timer);
    };
  }, [onNewFollowers]);

  const visible = (items ?? []).filter((item) =>
    filter === "all" ? true : filter === "follows" ? item.kind === "follow" : item.kind === "report",
  );

  return (
    <section className={styles.panel} aria-labelledby="activity-title">
      <div className={styles.panelHeader}>
        <h2 id="activity-title" className={styles.panelTitle}>Журнал действий</h2>
        <div className={styles.filters} role="tablist" aria-label="Что показывать">
          {(
            [
              ["all", "Все"],
              ["follows", "Подписки"],
              ["reports", "Жалобы"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={filter === id}
              className={`${styles.filter} ${filter === id ? styles.filterActive : ""}`}
              onClick={() => setFilter(id)}
            >
              {label}
            </button>
          ))}
        </div>
      </div>
      <ol className={styles.activity}>
        {items === null && <li className={styles.empty}>Загружаем…</li>}
        {items !== null && visible.length === 0 && (
          <li className={styles.empty}>Тут пока тихо. Здесь появятся новые подписчики, клипы, жалобы и итоги прогнозов</li>
        )}
        {visible.map((item) => {
          const { icon, tone, title, detail } = describe(item);
          return (
            <li key={item.id} className={styles.activityItem}>
              <span className={styles.activityIcon} style={{ color: tone }}>
                <Icon name={icon} size={16} />
              </span>
              <span className={styles.activityText}>
                <strong>{title}</strong>
                <span>{detail}</span>
              </span>
              <time className={styles.activityTime} dateTime={item.at}>{ago(item.at, now)}</time>
            </li>
          );
        })}
      </ol>
    </section>
  );
}
