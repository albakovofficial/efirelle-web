import type { AppContext } from "../../context.js";
import type { PushService } from "../push/service.js";
import type { StatsService } from "../stats/service.js";
import type { Transcoder } from "./transcoder.js";

/** Эфиры приходят в медиасервер по адресу live/<имя канала>. */
const PATH_PATTERN = /^live\/([a-z0-9_]{3,24})$/;

export function usernameFromPath(path: string): string | null {
  return PATH_PATTERN.exec(path)?.[1] ?? null;
}

/**
 * Состояние эфиров: начало, пауза, возвращение, окончание и сверка с медиасервером.
 * Эфир заканчивается, только когда его останавливают:
 *  - OBS: «Остановить трансляцию» — видео шло до последней секунды, и соединение закрылось сразу → эфир окончен;
 *    пропал интернет — видео перестало приходить заранее (медиасервер ждёт 10 секунд тишины) → пауза;
 *  - приложение: кнопка «Завершить» (POST /api/studio/end с force); свернули, звонок, пропала сеть → пауза.
 * На паузе зрители видят последний кадр и «Автор скоро вернётся»; вернулся сигнал — эфир продолжается.
 * Если автор так и не вернулся за `liveGraceSeconds` (10 минут) — эфир всё-таки завершается.
 */
/** «Остановить трансляцию»: видео приходило не раньше чем за столько до закрытия соединения. Обрыв — 10 секунд тишины. */
const CLEAN_STOP_MS = 5_000;

export class LiveService {
  constructor(
    private readonly ctx: AppContext,
    private readonly push: PushService,
    private readonly transcoder: Transcoder,
    private readonly stats: StatsService,
  ) {}

  /** Проверка ключа при подключении. Заодно запоминаем, откуда эфир: приложение или OBS. */
  async canPublish(username: string, key: string, source: "app" | "obs" = "obs"): Promise<boolean> {
    const row = await this.ctx.db.one(
      `UPDATE channels c SET publish_source = $3 FROM users u
       WHERE u.id = c.user_id AND u.username = $1 AND c.stream_key = $2 AND u.banned_at IS NULL
       RETURNING 1`,
      [username, key, source],
    );
    return row !== null;
  }

  /** Когда в последний раз от автора приходило видео (по счётчику байт медиасервера). */
  private readonly lastData = new Map<string, number>();

  /** Видео от автора пришло только что. */
  noteData(username: string, at = Date.now()): void {
    this.lastData.set(username, at);
  }

  /**
   * Раз в пару секунд: у кого из идущих эфиров прибавились принятые байты. Так отличаем «Остановить трансляцию»
   * (видео шло до самого конца) от обрыва (медиасервер закрывает соединение после 10 секунд тишины).
   */
  async sampleActivity(): Promise<void> {
    let items: { name: string; ready: boolean; inboundBytes?: number; bytesReceived?: number }[];
    try {
      const response = await fetch(`${this.ctx.config.mediaApiUrl}/v3/paths/list`, { signal: AbortSignal.timeout(1500) });
      if (!response.ok) return;
      items = ((await response.json()) as { items?: typeof items }).items ?? [];
    } catch {
      return;
    }
    for (const path of items) {
      const username = usernameFromPath(path.name);
      if (!username || !path.ready) continue;
      const bytes = path.inboundBytes ?? path.bytesReceived ?? 0;
      if (bytes !== this.bytes.get(username)) {
        this.bytes.set(username, bytes);
        this.noteData(username);
      }
    }
  }

  private readonly bytes = new Map<string, number>();

  /** Видео шло до последних секунд — значит, соединение закрыли нарочно («Остановить трансляцию»). */
  private stoppedOnPurpose(username: string): boolean {
    const last = this.lastData.get(username);
    return last !== undefined && Date.now() - last < CLEAN_STOP_MS;
  }

  async start(username: string): Promise<void> {
    this.noteData(username);
    const channelId = await this.ctx.db.transaction(async (client) => {
      const channel = await this.ctx.db.one<{ user_id: string; title: string; category_id: string; live_since: Date | null }>(
        `SELECT c.user_id, c.title, c.category_id, c.live_since FROM channels c JOIN users u ON u.id = c.user_id
         WHERE u.username = $1 FOR UPDATE OF c`,
        [username],
        client,
      );
      if (!channel) return null;
      if (channel.live_since) {
        // Автор вернулся во время паузы — тот же эфир продолжается, без новых уведомлений.
        const resumed = await client.query("UPDATE channels SET paused_at = NULL WHERE user_id = $1 AND paused_at IS NOT NULL", [
          channel.user_id,
        ]);
        if (resumed.rowCount) this.ctx.hub.broadcast(channel.user_id, { type: "paused", paused: false });
        return null;
      }
      const session = await this.ctx.db.one<{ id: string }>(
        // «Сохранять эфиры» запоминается для этого эфира (можно включить и во время эфира).
        `INSERT INTO stream_sessions (channel_id, title, category_id, save_recording)
         SELECT $1, $2, $3, save_recordings FROM channels WHERE user_id = $1 RETURNING id::text`,
        [channel.user_id, channel.title, channel.category_id],
        client,
      );
      await client.query("UPDATE channels SET live_since = now(), current_session_id = $1 WHERE user_id = $2", [session!.id, channel.user_id]);
      return channel.user_id;
    });
    // После перезапуска API эфир уже числится идущим — перекодирование всё равно нужно поднять.
    await this.transcoder.start(username);
    if (!channelId) return;
    this.ctx.hub.broadcast(channelId, { type: "live", live: true });
    // Уведомления не задерживают ответ медиасерверу: ошибка APNs эфир не ломает.
    this.push.notifyLive(channelId).catch(() => undefined);
  }

  /** Обрыв: эфир на паузе, пока автор не вернётся; без ожидания (0 секунд) — сразу конец. */
  async pause(username: string): Promise<void> {
    this.transcoder.stop(username);
    const channel = await this.ctx.db.one<{ publish_source: string | null }>(
      "SELECT c.publish_source FROM channels c JOIN users u ON u.id = c.user_id WHERE u.username = $1",
      [username],
    );
    // OBS остановили кнопкой — эфир окончен; обрыв (и любой разрыв приложения) — пауза.
    if (channel?.publish_source === "obs" && this.stoppedOnPurpose(username)) return this.stop(username);
    if (this.ctx.config.liveGraceSeconds === 0) return this.stop(username);
    const row = await this.ctx.db.one<{ user_id: string }>(
      `UPDATE channels c SET paused_at = now() FROM users u
       WHERE u.id = c.user_id AND u.username = $1 AND c.live_since IS NOT NULL AND c.paused_at IS NULL
       RETURNING c.user_id`,
      [username],
    );
    if (row) this.ctx.hub.broadcast(row.user_id, { type: "paused", paused: true });
  }

  async stop(username: string): Promise<void> {
    this.transcoder.stop(username);
    this.lastData.delete(username);
    this.bytes.delete(username);
    const row = await this.ctx.db.one<{ user_id: string }>(
      `WITH ended AS (
         UPDATE stream_sessions s SET ended_at = now()
         FROM channels c JOIN users u ON u.id = c.user_id
         WHERE u.username = $1 AND s.id = c.current_session_id
         RETURNING c.user_id
       )
       UPDATE channels SET live_since = NULL, current_session_id = NULL, paused_at = NULL,
         pinned_message_id = NULL, pinned_by = NULL, pinned_at = NULL, pinned_until = NULL
       WHERE user_id = (SELECT user_id FROM ended) RETURNING user_id`,
      [username],
    );
    if (!row) return;
    this.ctx.hub.broadcast(row.user_id, { type: "live", live: false });
    this.push.endActivities(row.user_id).catch(() => undefined);
  }

  /**
   * Сверка с медиасервером: эфиры, которых в нём больше нет, встают на паузу,
   * а паузы дольше `liveGraceSeconds` завершаются. Нужна и после перезапуска API или медиасервера,
   * когда сигнал об обрыве мог потеряться.
   */
  async reconcile(): Promise<void> {
    await this.finishExpiredPauses();
    let ready: Set<string>;
    try {
      const response = await fetch(`${this.ctx.config.mediaApiUrl}/v3/paths/list`, { signal: AbortSignal.timeout(3000) });
      if (!response.ok) return;
      const body = (await response.json()) as { items?: { name: string; ready: boolean }[] };
      ready = new Set((body.items ?? []).filter((p) => p.ready).flatMap((p) => usernameFromPath(p.name) ?? []));
    } catch {
      return; // Медиасервер недоступен — ничего не меняем.
    }
    const live = await this.ctx.db.rows<{ username: string }>(
      "SELECT u.username FROM channels c JOIN users u ON u.id = c.user_id WHERE c.live_since IS NOT NULL",
    );
    for (const { username } of live) {
      if (!ready.has(username)) await this.pause(username);
    }
    for (const username of ready) await this.start(username);
  }

  /** Автор не вернулся за `liveGraceSeconds` — эфир завершается. */
  async finishExpiredPauses(): Promise<void> {
    const expired = await this.ctx.db.rows<{ username: string }>(
      `SELECT u.username FROM channels c JOIN users u ON u.id = c.user_id
       WHERE c.paused_at < now() - make_interval(secs => $1)`,
      [this.ctx.config.liveGraceSeconds],
    );
    for (const { username } of expired) await this.stop(username);
  }

  /** Раз в полминуты: пик зрителей идущих эфиров и точка для графика статистики. */
  async recordViewers(): Promise<void> {
    const live = await this.ctx.db.rows<{ user_id: string; current_session_id: string }>(
      "SELECT user_id, current_session_id::text FROM channels WHERE current_session_id IS NOT NULL",
    );
    const samples = live.map((row) => ({ sessionId: row.current_session_id, viewers: this.ctx.hub.viewers(row.user_id) }));
    for (const { sessionId, viewers } of samples) {
      await this.ctx.db.pool.query("UPDATE stream_sessions SET peak_viewers = GREATEST(peak_viewers, $1) WHERE id = $2", [
        viewers,
        sessionId,
      ]);
    }
    await this.stats.sample(samples);
  }
}
