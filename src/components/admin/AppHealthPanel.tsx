import { FormCard } from "@/components/forms/FormCard/FormCard";
import type { AppHealth } from "@/data/api";
import styles from "./AppHealthPanel.module.css";

const KIND_LABEL: Record<string, string> = {
  crash: "Падение",
  hang: "Зависание",
  cpu: "Перегрев процессора",
  disk: "Много записи на диск",
  launch: "Долгий запуск",
};

const FUNNEL: { key: keyof AppHealth["funnel"]; label: string }[] = [
  { key: "opened", label: "Открыли приложение" },
  { key: "signedUp", label: "Зарегистрировались" },
  { key: "followed", label: "Подписались на канал" },
  { key: "watched", label: "Смотрели эфир" },
  { key: "broadcast", label: "Вышли в эфир" },
];

const dateFormat = new Intl.DateTimeFormat("ru", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

/** Сбои приложения и путь новых пользователей — по устройствам (установкам), за последние дни. */
export function AppHealthPanel({ health }: { health: AppHealth }) {
  const top = Math.max(1, health.funnel.opened);
  return (
    <div className={styles.grid}>
      <FormCard as="div" title="Путь пользователей" subtitle={`Устройства за ${health.days} дней: сколько дошли до каждого шага`}>
        <ul className={styles.funnel}>
          {FUNNEL.map(({ key, label }) => {
            const value = health.funnel[key];
            return (
              <li key={key}>
                <div className={styles.row}>
                  <span>{label}</span>
                  <strong>
                    {value}
                    {key !== "opened" && health.funnel.opened > 0 && <span className={styles.muted}> · {Math.round((value / top) * 100)}%</span>}
                  </strong>
                </div>
                <div className={styles.bar} aria-hidden="true">
                  <span style={{ width: `${Math.min(100, (value / top) * 100)}%` }} />
                </div>
              </li>
            );
          })}
        </ul>
      </FormCard>

      <FormCard
        as="div"
        title="Сбои приложения"
        subtitle={health.crashesByVersion.length ? `За ${health.days} дней, по версиям` : `За ${health.days} дней сбоев не было`}
      >
        {health.crashesByVersion.length > 0 && (
          <table className={styles.table}>
            <thead>
              <tr>
                <th>Версия</th>
                <th>Что</th>
                <th>Раз</th>
                <th>Устройств</th>
              </tr>
            </thead>
            <tbody>
              {health.crashesByVersion.map((r) => (
                <tr key={`${r.appVersion}-${r.kind}`}>
                  <td>{r.appVersion}</td>
                  <td>{KIND_LABEL[r.kind] ?? r.kind}</td>
                  <td>{r.count}</td>
                  <td>{r.devices}</td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {health.recentReports.length > 0 && (
          <details className={styles.details}>
            <summary>Последние отчёты ({health.recentReports.length})</summary>
            <ul className={styles.reports}>
              {health.recentReports.map((r) => (
                <li key={r.id}>
                  <a href={`/api/admin/app-diagnostics/${r.id}`} target="_blank" rel="noreferrer">
                    {KIND_LABEL[r.kind] ?? r.kind}: {r.summary}
                  </a>
                  <span className={styles.muted}>
                    {r.appVersion} · {r.osVersion} · {r.device} · {dateFormat.format(new Date(r.receivedAt))}
                  </span>
                </li>
              ))}
            </ul>
          </details>
        )}
      </FormCard>
    </div>
  );
}
