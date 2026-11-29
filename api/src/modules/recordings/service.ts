import type { AppContext } from "../../context.js";
import { badRequest, forbidden, notFound, tooManyRequests } from "../../lib/http.js";
import type { ChannelDto, ChannelRepository, ChannelRow } from "../channels/repository.js";

/** Записи эфиров хранит медиасервер столько (см. recordDeleteAfter в deploy/provision.sh). */
const RECORDINGS_KEEP_HOURS = 72;
/** Клип — последние N секунд эфира. Задержка эфира ~5 с, её тоже отматываем. */
export const CLIP_SECONDS = 30;
const LATENCY_SECONDS = 5;
/** Запись дописывается кусками по секунде: ждём, прежде чем вырезать клип. */
const CLIP_SETTLE_MS = 8_000;
const CLIPS_PER_USER_PER_DAY = 20;
const CLIP_MAX_BYTES = 80 * 1024 * 1024;

interface RecordingRow {
  id: string;
  title: string;
  category: string;
  started_at: Date;
  ended_at: Date;
  peak_viewers: number;
  progress: number;
}

export interface RecordingDto {
  id: string;
  title: string;
  category: string;
  startedAt: string;
  durationSeconds: number;
  peakViewers: number;
  url: string;
  /** Где этот зритель остановился, секунд; 0 — не смотрел. */
  progressSeconds: number;
}

/** Запись, которую зритель начал и не досмотрел. */
export interface ContinueWatchingDto {
  channel: ChannelDto;
  recording: RecordingDto;
}

/** Запись есть, если автор включил «Сохранять эфиры» и не удалил её. */
const SAVED = "s.save_recording AND s.recording_deleted_at IS NULL";

/** Досмотренной считается запись, до конца которой осталось меньше этого. */
const FINISHED_TAIL_SECONDS = 30;
/** Начатой — запись, просмотренная хотя бы столько. */
const STARTED_SECONDS = 30;

export interface ClipDto {
  id: string;
  title: string;
  channel: ChannelDto;
  author: string | null;
  status: "processing" | "ready" | "failed";
  url: string | null;
  durationSeconds: number;
  views: number;
  createdAt: string;
}

interface ClipRow {
  id: string;
  channel_id: string;
  title: string;
  author: string | null;
  status: ClipDto["status"];
  url: string | null;
  duration_seconds: number;
  views: number;
  created_at: Date;
}

const CLIP_SELECT = `
  SELECT c.id::text, c.channel_id, c.title, u.display_name AS author, c.status, c.url, c.duration_seconds, c.views, c.created_at
  FROM clips c LEFT JOIN users u ON u.id = c.creator_id`;

/** Записи эфиров (из медиасервера) и клипы (вырезанные файлы). */
export class RecordingService {
  private processing = false;

  constructor(
    private readonly ctx: AppContext,
    private readonly channels: ChannelRepository,
  ) {}

  /** Завершённые эфиры канала, записи которых ещё хранятся; с местом, где зритель остановился. */
  async recordings(channel: ChannelRow, viewerId: string | null = null): Promise<RecordingDto[]> {
    const rows = await this.ctx.db.rows<RecordingRow>(
      `SELECT s.id::text, s.title, cat.name AS category, s.started_at, s.ended_at, s.peak_viewers,
              COALESCE(p.position_seconds, 0) AS progress
       FROM stream_sessions s JOIN categories cat ON cat.id = s.category_id
       LEFT JOIN watch_progress p ON p.session_id = s.id AND p.user_id = $3
       WHERE s.channel_id = $1 AND s.ended_at IS NOT NULL AND s.started_at > now() - make_interval(hours => $2)
         AND s.ended_at - s.started_at > interval '1 minute' AND ${SAVED}
       ORDER BY s.started_at DESC LIMIT 20`,
      [channel.id, RECORDINGS_KEEP_HOURS, viewerId],
    );
    return rows.map((row) => this.toRecording(row, channel.username, channel.display_name));
  }

  /** «Продолжить просмотр»: начатые и не досмотренные записи, последние первыми. */
  async continueWatching(viewerId: string, limit = 10): Promise<ContinueWatchingDto[]> {
    const rows = await this.ctx.db.rows<RecordingRow & { username: string }>(
      `SELECT s.id::text, s.title, cat.name AS category, s.started_at, s.ended_at, s.peak_viewers,
              p.position_seconds AS progress, u.username
       FROM watch_progress p
       JOIN stream_sessions s ON s.id = p.session_id
       JOIN categories cat ON cat.id = s.category_id
       JOIN users u ON u.id = s.channel_id
       WHERE p.user_id = $1 AND s.ended_at IS NOT NULL AND s.started_at > now() - make_interval(hours => $2)
         AND p.position_seconds >= $3
         AND p.position_seconds < EXTRACT(EPOCH FROM s.ended_at - s.started_at) - $4
         AND u.banned_at IS NULL AND ${SAVED}
       ORDER BY p.updated_at DESC LIMIT $5`,
      [viewerId, RECORDINGS_KEEP_HOURS, STARTED_SECONDS, FINISHED_TAIL_SECONDS, limit],
    );
    const result: ContinueWatchingDto[] = [];
    for (const row of rows) {
      const channel = await this.channels.bySlug(row.username);
      if (!channel) continue;
      result.push({ channel: this.channels.toChannel(channel), recording: this.toRecording(row, channel.username, channel.display_name) });
    }
    return result;
  }

  /** Запоминает, где зритель остановился; записи, которой уже нет, нет и прогресса. */
  async saveProgress(viewerId: string, sessionId: string, positionSeconds: number): Promise<void> {
    if (!/^\d{1,18}$/.test(sessionId)) throw notFound("Запись не найдена");
    const saved = await this.ctx.db.pool.query(
      `INSERT INTO watch_progress (user_id, session_id, position_seconds)
       SELECT $1, s.id, LEAST($3, EXTRACT(EPOCH FROM s.ended_at - s.started_at)::int) FROM stream_sessions s
       WHERE s.id = $2::bigint AND s.ended_at IS NOT NULL AND ${SAVED}
       ON CONFLICT (user_id, session_id) DO UPDATE SET position_seconds = EXCLUDED.position_seconds, updated_at = now()`,
      [viewerId, sessionId, Math.max(0, Math.round(positionSeconds))],
    );
    if (saved.rowCount === 0) throw notFound("Запись не найдена");
  }

  /** Автор (или администратор) удаляет запись: она пропадает у всех, вместе с «Продолжить просмотр». */
  async deleteRecording(actor: { id: string; role: string }, sessionId: string): Promise<void> {
    if (!/^\d{1,18}$/.test(sessionId)) throw notFound("Запись не найдена");
    const session = await this.ctx.db.one<{ channel_id: string }>(
      "SELECT channel_id FROM stream_sessions WHERE id = $1::bigint AND ended_at IS NOT NULL AND recording_deleted_at IS NULL",
      [sessionId],
    );
    if (!session) throw notFound("Запись не найдена");
    if (actor.role !== "admin" && actor.id !== session.channel_id) throw forbidden();
    await this.ctx.db.transaction(async (client) => {
      await client.query("UPDATE stream_sessions SET recording_deleted_at = now() WHERE id = $1::bigint", [sessionId]);
      await client.query("DELETE FROM watch_progress WHERE session_id = $1::bigint", [sessionId]);
    });
  }

  private toRecording(row: RecordingRow, username: string, displayName: string): RecordingDto {
    const duration = Math.round((row.ended_at.getTime() - row.started_at.getTime()) / 1000);
    return {
      id: row.id,
      title: row.title || `Эфир ${displayName}`,
      category: row.category,
      startedAt: row.started_at.toISOString(),
      durationSeconds: duration,
      peakViewers: row.peak_viewers,
      url: this.playbackLink(username, row.started_at, duration),
      progressSeconds: row.progress,
    };
  }

  async clipsOfChannel(channelId: string, limit = 12): Promise<ClipDto[]> {
    const rows = await this.ctx.db.rows<ClipRow>(
      `${CLIP_SELECT} WHERE c.channel_id = $1 AND c.status <> 'failed' ORDER BY c.created_at DESC LIMIT $2`,
      [channelId, limit],
    );
    return this.toDtos(rows);
  }

  /** Свежие популярные клипы платформы — для главной. */
  async popularClips(limit = 12): Promise<ClipDto[]> {
    const rows = await this.ctx.db.rows<ClipRow>(
      `${CLIP_SELECT} WHERE c.status = 'ready' AND c.created_at > now() - interval '7 days'
       ORDER BY c.views DESC, c.created_at DESC LIMIT $1`,
      [limit],
    );
    return this.toDtos(rows);
  }

  async clip(id: string): Promise<ClipDto> {
    const row = await this.ctx.db.one<ClipRow>(`${CLIP_SELECT} WHERE c.id = $1 AND c.status <> 'failed'`, [id]);
    if (!row) throw notFound("Клип не найден");
    return (await this.toDtos([row]))[0]!;
  }

  /** Клип последних 30 секунд идущего эфира. Файл готовится в фоне. */
  async createClip(creatorId: string, channel: ChannelRow, title: string): Promise<ClipDto> {
    if (!channel.live_since || !channel.current_session_id) throw badRequest("Клип можно сделать только во время эфира", "not_live");
    const today = await this.ctx.db.one<{ count: number }>(
      "SELECT count(*)::int AS count FROM clips WHERE creator_id = $1 AND created_at > now() - interval '1 day'",
      [creatorId],
    );
    if ((today?.count ?? 0) >= CLIPS_PER_USER_PER_DAY) throw tooManyRequests("На сегодня клипов хватит — попробуйте завтра");
    const liveFor = (Date.now() - channel.live_since.getTime()) / 1000;
    const duration = Math.max(5, Math.min(CLIP_SECONDS, Math.floor(liveFor - LATENCY_SECONDS)));
    const startAt = new Date(Date.now() - (duration + LATENCY_SECONDS) * 1000);
    const row = await this.ctx.db.one<{ id: string }>(
      `INSERT INTO clips (channel_id, session_id, creator_id, title, start_at, duration_seconds)
       VALUES ($1, $2, $3, $4, $5, $6) RETURNING id::text`,
      [channel.id, channel.current_session_id, creatorId, title, startAt, duration],
    );
    setTimeout(() => void this.processPending().catch(() => undefined), CLIP_SETTLE_MS).unref();
    return this.clip(row!.id);
  }

  async deleteClip(actor: { id: string; role: string }, id: string): Promise<void> {
    const clip = await this.ctx.db.one<{ channel_id: string; creator_id: string | null; url: string | null }>(
      "SELECT channel_id, creator_id, url FROM clips WHERE id = $1",
      [id],
    );
    if (!clip) throw notFound("Клип не найден");
    if (actor.role !== "admin" && actor.id !== clip.channel_id && actor.id !== clip.creator_id) throw forbidden();
    await this.ctx.db.pool.query("DELETE FROM clips WHERE id = $1", [id]);
    await this.ctx.uploads.remove(clip.url);
  }

  async countView(id: string): Promise<void> {
    await this.ctx.db.pool.query("UPDATE clips SET views = views + 1 WHERE id = $1", [id]);
  }

  /** Вырезает файлы для ожидающих клипов. Вызывается после создания клипа и раз в полминуты. */
  async processPending(): Promise<void> {
    if (this.processing) return;
    this.processing = true;
    try {
      const pending = await this.ctx.db.rows<{ id: string; username: string; start_at: Date; duration_seconds: number; created_at: Date }>(
        `SELECT c.id::text, u.username, c.start_at, c.duration_seconds, c.created_at
         FROM clips c JOIN users u ON u.id = c.channel_id
         WHERE c.status = 'processing' AND c.created_at < now() - make_interval(secs => $1)
         ORDER BY c.id LIMIT 10`,
        [CLIP_SETTLE_MS / 1000 - 1],
      );
      for (const clip of pending) {
        const url = await this.cut(clip.username, clip.start_at, clip.duration_seconds).catch(() => null);
        // Через 10 минут без записи клип считается неудачным (запись могла быть выключена).
        const expired = Date.now() - clip.created_at.getTime() > 10 * 60_000;
        if (url) await this.ctx.db.pool.query("UPDATE clips SET status = 'ready', url = $1 WHERE id = $2", [url, clip.id]);
        else if (expired) await this.ctx.db.pool.query("UPDATE clips SET status = 'failed' WHERE id = $1", [clip.id]);
      }
    } finally {
      this.processing = false;
    }
  }

  /** Публичная ссылка на отрезок записи: nginx передаёт /playback/ медиасерверу. */
  private playbackLink(username: string, start: Date, durationSeconds: number): string {
    const query = new URLSearchParams({ path: `live/${username}`, start: start.toISOString(), duration: String(durationSeconds) });
    return `${this.ctx.config.publicUrl}/playback/get?${query}`;
  }

  private async cut(username: string, start: Date, durationSeconds: number): Promise<string | null> {
    const query = new URLSearchParams({ path: `live/${username}`, start: start.toISOString(), duration: String(durationSeconds), format: "mp4" });
    const response = await fetch(`${this.ctx.config.playbackUrl}/get?${query}`, { signal: AbortSignal.timeout(60_000) });
    if (!response.ok) return null;
    const body = Buffer.from(await response.arrayBuffer());
    if (body.length < 1024 || body.length > CLIP_MAX_BYTES) return null;
    return this.ctx.uploads.saveClip(body);
  }

  private async toDtos(rows: ClipRow[]): Promise<ClipDto[]> {
    const channels = new Map<string, ChannelDto | null>();
    const result: ClipDto[] = [];
    for (const row of rows) {
      if (!channels.has(row.channel_id)) {
        const found = await this.channels.byId(row.channel_id);
        channels.set(row.channel_id, found ? this.channels.toChannel(found) : null);
      }
      const channel = channels.get(row.channel_id);
      if (!channel) continue;
      result.push({
        id: row.id,
        title: row.title,
        channel,
        author: row.author,
        status: row.status,
        url: row.url,
        durationSeconds: row.duration_seconds,
        views: row.views,
        createdAt: row.created_at.toISOString(),
      });
    }
    return result;
  }
}
