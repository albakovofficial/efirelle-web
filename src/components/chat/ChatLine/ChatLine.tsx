import Link from "next/link";
import type { ReactNode } from "react";
import { Avatar } from "@/components/ui/Avatar/Avatar";
import { Badge } from "@/components/ui/Badge/Badge";
import { tones, toneStyle } from "@/theme/tones";
import type { ChatEntry, ChatMessage, Emote } from "@/types";
import { ChatText, mentions } from "../ChatText/ChatText";
import { RoleIcon } from "../RoleIcon/RoleIcon";
import styles from "./ChatLine.module.css";

interface ChatLineProps {
  entry: ChatEntry;
  /** Действия с сообщением (меню «⋯»). */
  menu?: ReactNode;
  emotes: Emote[];
  /** Адрес канала зрителя — его упоминания подсвечиваются. */
  username?: string;
}

const time = new Intl.DateTimeFormat("ru-RU", { hour: "2-digit", minute: "2-digit" });

/** Инициалы для аватарки: с сервера, а если их нет — первые буквы имени. */
export function initialsOf(message: ChatMessage): string {
  if (message.initials) return message.initials;
  const words = message.author.trim().split(/\s+/);
  return (words.length > 1 ? words[0]![0]! + words[1]![0]! : message.author.slice(0, 2)).toUpperCase();
}

/**
 * Одна запись чата. Сообщение: аватарка, ник со значком роли и временем, текст. Автор эфира — красные «волны эфира»,
 * плашка «АВТОР» и лёгкая красная подсветка; модератор — изумрудный щит. Событие канала (рейд) — цветная плашка.
 */
export function ChatLine({ entry, menu, emotes, username }: ChatLineProps) {
  if (entry.kind === "event") {
    return (
      <li className={styles.event} style={toneStyle(entry.tone)}>
        {entry.text}
        {entry.link && (
          <>
            {" "}
            <Link href={entry.link.href} className={styles.eventLink}>
              {entry.link.label}
            </Link>
          </>
        )}
      </li>
    );
  }

  const role = entry.badge?.type;
  const isAuthor = role === "broadcaster";
  const highlight = isAuthor ? styles.author : mentions(entry.text, username) ? styles.mentioned : "";
  return (
    <li className={`${styles.message} ${highlight}`}>
      <Avatar initials={initialsOf(entry)} tone={entry.tone} size="sm" imageUrl={entry.avatarUrl} />
      <div className={styles.body}>
        {entry.replyTo && (
          <span className={styles.reply}>
            ↪ {entry.replyTo.author}: {entry.replyTo.text}
          </span>
        )}
        <div className={styles.header}>
          {(role === "broadcaster" || role === "moderator") && <RoleIcon role={role} />}
          <span className={styles.name} style={isAuthor ? undefined : { color: tones[entry.tone].ink }}>
            {entry.author}
          </span>
          {isAuthor && <span className={styles.label}>АВТОР</span>}
          {role === "newcomer" && (
            <Badge variant="tone" tone="sky" size="sm">
              НОВЫЙ
            </Badge>
          )}
          <time className={styles.time} dateTime={entry.createdAt}>
            {time.format(new Date(entry.createdAt))}
          </time>
        </div>
        <p className={styles.text}>
          <ChatText text={entry.text} emotes={emotes} username={username} />
        </p>
      </div>
      {menu}
    </li>
  );
}
