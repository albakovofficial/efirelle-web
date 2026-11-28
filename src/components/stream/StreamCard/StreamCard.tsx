import Link from "next/link";
import { Avatar } from "@/components/ui/Avatar/Avatar";
import { Badge, LiveBadge } from "@/components/ui/Badge/Badge";
import { Thumbnail } from "@/components/ui/Thumbnail/Thumbnail";
import { formatCount, VIEWER_FORMS } from "@/lib/format";
import { channelHref } from "@/lib/routes";
import type { Stream } from "@/types";
import styles from "./StreamCard.module.css";

/**
 * Карточка эфира, как в приложении: крупный кадр эфира с «В ЭФИРЕ» и зрителями,
 * под ним аватар в красном кольце, название в две строки и «канал · категория».
 */
export function StreamCard({ stream }: { stream: Stream }) {
  const { channel } = stream;
  return (
    <Link href={channelHref(channel.slug)} className={styles.card}>
      <Thumbnail tone={stream.tone} image={stream.thumbnailUrl} radius="xl">
        <span className={styles.badges}>
          <LiveBadge size="sm" />
          <Badge variant="glass" size="sm">{formatCount(stream.viewers, VIEWER_FORMS)}</Badge>
        </span>
        {stream.paused && <span className={styles.paused}>Автор скоро вернётся</span>}
      </Thumbnail>
      <span className={styles.body}>
        <Avatar initials={channel.initials} tone={channel.tone} imageUrl={channel.avatarUrl} ring="live" />
        <span className={styles.text}>
          <span className={styles.title}>{stream.title}</span>
          <span className={styles.meta}>{channel.name} · {stream.category}</span>
        </span>
      </span>
    </Link>
  );
}
