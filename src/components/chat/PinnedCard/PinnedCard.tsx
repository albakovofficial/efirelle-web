"use client";

import { useEffect, useState } from "react";
import { Icon } from "@/components/ui/Icon/Icon";
import type { ChatPin, Emote } from "@/types";
import { ChatText } from "../ChatText/ChatText";
import { RoleIcon } from "../RoleIcon/RoleIcon";
import styles from "./PinnedCard.module.css";

interface PinnedCardProps {
  pin: ChatPin;
  emotes: Emote[];
  username?: string;
  /** Автор эфира или модератор — может открепить для всех. */
  canUnpin: boolean;
  onHide: () => void;
  onUnpin: () => void;
  /** Срок закрепа вышел — сервер его уже не отдаёт, убираем и у себя. */
  onExpired: () => void;
}

const time = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" });

/**
 * Закреплённое сообщение над чатом — в цвете того, кто закрепил: от автора эфира красное, от модератора изумрудное.
 * Свёрнуто — одна строка; нажатие разворачивает: весь текст, когда и до какого времени, «Скрыть» и «Открепить».
 */
export function PinnedCard({ pin, emotes, username, canUnpin, onHide, onUnpin, onExpired }: PinnedCardProps) {
  const [expanded, setExpanded] = useState(false);
  const isAuthor = pin.pinnedBy.role === "broadcaster";

  useEffect(() => {
    if (!pin.until) return;
    const timer = setTimeout(onExpired, Math.max(0, new Date(pin.until).getTime() - Date.now()));
    return () => clearTimeout(timer);
  }, [pin.until, onExpired]);

  const until = pin.until ? `до ${time.format(new Date(pin.until))}` : "до конца эфира";
  return (
    <section className={`${styles.card} ${isAuthor ? styles.author : styles.moderator}`} aria-label={`Закреплено, ${pin.pinnedBy.name}`}>
      <button type="button" className={styles.toggle} aria-expanded={expanded} onClick={() => setExpanded((value) => !value)}>
        <span className={styles.head}>
          <span className={styles.chip}>
            <Icon name="pin" size={11} />
            ЗАКРЕП
          </span>
          <RoleIcon role={pin.pinnedBy.role} />
          <span className={styles.name}>{pin.pinnedBy.name}</span>
          <Icon name="chevronDown" size={16} className={`${styles.chevron} ${expanded ? styles.open : ""}`} />
        </span>
        <span className={`${styles.text} ${expanded ? "" : styles.clamped}`}>
          {pin.message.authorSlug !== pin.pinnedBy.slug && <strong>{pin.message.author}: </strong>}
          <ChatText text={pin.message.text} emotes={emotes} username={username} />
        </span>
      </button>
      {expanded && (
        <div className={styles.footer}>
          <span className={styles.when}>
            в {time.format(new Date(pin.pinnedAt))} · {until}
          </span>
          <button type="button" className={styles.action} onClick={onHide}>
            <Icon name="eyeOff" size={15} />
            Скрыть
          </button>
          {canUnpin && (
            <button type="button" className={`${styles.action} ${styles.danger}`} onClick={onUnpin}>
              <Icon name="unpin" size={15} />
              Открепить
            </button>
          )}
        </div>
      )}
    </section>
  );
}
