import Link from "next/link";
import { Thumbnail } from "@/components/ui/Thumbnail/Thumbnail";
import { formatDuration } from "@/lib/format";
import { channelHref } from "@/lib/routes";
import type { HomeFeed } from "@/types";
import styles from "./ContinueWatching.module.css";

/** «Продолжить просмотр»: начатые записи эфиров с полоской «сколько досмотрено». Запись открывается на канале с места остановки. */
export function ContinueWatching({ items }: { items: HomeFeed["continueWatching"] }) {
  return (
    <ul className={styles.list}>
      {items.map(({ channel, recording }) => {
        const progress = Math.min(1, recording.progressSeconds / Math.max(1, recording.durationSeconds));
        return (
          <li key={recording.id}>
            <Link href={`${channelHref(channel.slug)}?recording=${recording.id}#recordings`} className={styles.card}>
              <Thumbnail tone={channel.tone} ratio="16/9" radius="md">
                <span className={styles.left}>осталось {formatDuration(recording.durationSeconds - recording.progressSeconds)}</span>
                <span className={styles.bar} aria-label={`Досмотрено ${Math.round(progress * 100)}%`}>
                  <span style={{ width: `${progress * 100}%` }} />
                </span>
              </Thumbnail>
              <span className={styles.channel}>{channel.name}</span>
              <span className={styles.title}>{recording.title}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
