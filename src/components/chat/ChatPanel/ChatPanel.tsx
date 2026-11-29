"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useWatchRoom } from "@/components/watch/WatchRoom/WatchRoom";
import { Button } from "@/components/ui/Button/Button";
import { SegmentedControl, type SegmentOption } from "@/components/ui/SegmentedControl/SegmentedControl";
import { api } from "@/lib/api-client";
import { rulesHint } from "@/lib/chat-rules";
import { channelHref, loginHref } from "@/lib/routes";
import type { ChatMessage } from "@/types";
import { isImportant } from "../chatBadge";
import { ChatComposer } from "../ChatComposer/ChatComposer";
import { ChatLine } from "../ChatLine/ChatLine";
import { ChatShield } from "../ChatShield/ChatShield";
import { MessageMenu } from "../MessageMenu/MessageMenu";
import { PinnedCard } from "../PinnedCard/PinnedCard";
import { PredictionCard } from "../PredictionCard/PredictionCard";
import styles from "./ChatPanel.module.css";

type ChatView = "all" | "important";

const viewOptions: readonly SegmentOption<ChatView>[] = [
  { value: "all", label: "Все" },
  { value: "important", label: "Важное" },
];

const NOTICE_SECONDS = 5;

/** Чат эфира: лента в реальном времени, прогноз, поле ввода. Данные — из комнаты эфира. */
export function ChatPanel() {
  const room = useWatchRoom();
  const { watch, viewer, entries, prediction, notice, dismissNotice } = room;
  const [view, setView] = useState<ChatView>("all");
  const [replyTo, setReplyTo] = useState<ChatMessage | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  const canDelete = watch.isOwner || viewer?.role === "admin";
  /** Автор эфира и модераторы закрепляют сообщения. */
  const canPin = canDelete;
  const { pinned, setPinned } = room;
  /** Закреп, который зритель скрыл у себя; новый закреп снова виден. */
  const [hiddenPinKey, setHiddenPinKey] = useState<string | null>(null);
  const pinKey = pinned ? `${pinned.message.id}:${pinned.pinnedAt}` : null;
  const clearPin = useCallback(() => setPinned(null), [setPinned]);

  const visible = useMemo(
    () => (view === "all" ? entries : entries.filter((e) => e.kind === "event" || isImportant(e.badge))),
    [entries, view],
  );

  // Держим ленту прокрученной к последнему сообщению.
  useEffect(() => {
    const list = listRef.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [visible]);

  useEffect(() => {
    if (!notice) return;
    const timer = setTimeout(dismissNotice, NOTICE_SECONDS * 1000);
    return () => clearTimeout(timer);
  }, [notice, dismissNotice]);

  return (
    <aside aria-label="Чат эфира" className={styles.panel}>
      <div className={styles.head}>
        <h2 className={styles.title}>Чат{!room.connected && <span className={styles.offline}> · подключение…</span>}</h2>
        <SegmentedControl label="Что показывать в чате" options={viewOptions} value={view} onChange={setView} variant="tray" />
      </div>

      {prediction && (prediction.status === "open" || prediction.status === "locked" || prediction.status === "resolved") && (
        <div className={styles.prediction}>
          <PredictionCard prediction={prediction} canVote={viewer !== null && !watch.isOwner} onVoted={room.setPrediction} />
        </div>
      )}

      {pinned && pinKey !== hiddenPinKey && (
        <PinnedCard
          key={pinKey}
          pin={pinned}
          emotes={watch.emotes}
          username={viewer?.username}
          canUnpin={canPin}
          onHide={() => setHiddenPinKey(pinKey)}
          onUnpin={() => {
            api.unpin(watch.channel.slug).then(clearPin, () => undefined);
          }}
          onExpired={clearPin}
        />
      )}

      <ol ref={listRef} className={styles.list} aria-live="polite" aria-relevant="additions">
        {visible.length === 0 && <li className={styles.empty}>Сообщений пока нет — напишите первым</li>}
        {visible.map((entry) => (
          <ChatLine
            key={entry.id}
            entry={entry}
            emotes={watch.emotes}
            username={viewer?.username}
            menu={
              viewer && entry.kind === "message" && (entry.authorId !== viewer.id || canPin) ? (
                <MessageMenu
                  message={entry}
                  isOwn={entry.authorId === viewer.id}
                  isChannelOwner={watch.isOwner}
                  canDelete={canDelete}
                  canPin={canPin}
                  onPinned={setPinned}
                  onDeleted={() => room.removeMessage(entry.id)}
                  onBlocked={() => room.hideAuthor(entry.authorId)}
                  onReply={() => setReplyTo(entry)}
                />
              ) : undefined
            }
          />
        ))}
      </ol>

      {notice && (
        <p className={styles.notice} role="status">
          {notice}
        </p>
      )}

      {viewer && watch.isOwner && <ChatShield rules={room.rules} onChange={room.setRules} />}

      {viewer ? (
        <ChatComposer
          sparks={viewer.sparks}
          emotes={watch.emotes}
          replyTo={replyTo}
          onCancelReply={() => setReplyTo(null)}
          hint={watch.isOwner ? null : rulesHint(room.rules)}
          onSend={(text) => {
            const sent = room.send(text, replyTo?.id);
            if (sent) setReplyTo(null);
            return sent;
          }}
        />
      ) : (
        <div className={styles.guest}>
          <p>Войдите, чтобы писать в чат и участвовать в прогнозах</p>
          <Button href={loginHref(channelHref(watch.channel.slug))} variant="primary">
            Войти
          </Button>
        </div>
      )}
    </aside>
  );
}
