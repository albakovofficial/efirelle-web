import { spawn } from "node:child_process";
import { mkdir, rename, unlink } from "node:fs/promises";
import { join } from "node:path";
import type { AppContext } from "../../context.js";

/** Снимает один кадр эфира в JPEG (`file`). Возвращает, получилось ли. */
export type CaptureFrame = (username: string, file: string) => Promise<boolean>;

const RTMP = "rtmp://127.0.0.1:1935";
/** ffmpeg, который не дождался кадра, останавливаем — эфир мог оборваться. */
const CAPTURE_TIMEOUT_MS = 15_000;

/** Кадр через ffmpeg: 640×360, JPEG среднего качества (~30–60 КБ). Нет ffmpeg или эфира — `false`. */
export const ffmpegCapture: CaptureFrame = (username, file) =>
  new Promise((resolve) => {
    const child = spawn(
      "ffmpeg",
      ["-hide_banner", "-loglevel", "error", "-rw_timeout", "10000000", "-i", `${RTMP}/live/${username}`,
       "-frames:v", "1", "-vf", "scale=640:360:force_original_aspect_ratio=increase,crop=640:360", "-q:v", "6", "-y", file],
      { stdio: "ignore" },
    );
    const timer = setTimeout(() => child.kill("SIGKILL"), CAPTURE_TIMEOUT_MS);
    child.on("error", () => {
      clearTimeout(timer);
      resolve(false);
    });
    child.on("exit", (code) => {
      clearTimeout(timer);
      resolve(code === 0);
    });
  });

/**
 * Настоящие превью эфиров: раз в минуту — свежий кадр каждого идущего эфира.
 * Файлы лежат в media/thumbs/<канал>.jpg (раздаёт nginx), в адресе — время снимка, чтобы обходить кэш.
 * Превью старше 5 минут не отдаём: лучше обложка цвета категории, чем устаревший кадр.
 */
export class Thumbnails {
  static readonly INTERVAL_MS = 60_000;
  static readonly STALE_MS = 5 * 60_000;
  /** Первый кадр — через несколько секунд после начала эфира, когда видео уже пошло. */
  static readonly FIRST_DELAY_MS = 5_000;
  /** Сколько кадров снимаем одновременно: ffmpeg нагружает процессор. */
  static readonly PARALLEL = 2;

  private readonly captured = new Map<string, number>();
  private readonly running = new Set<string>();

  constructor(
    private readonly ctx: AppContext,
    private readonly capture: CaptureFrame = ffmpegCapture,
    private readonly now: () => number = Date.now,
  ) {}

  private get dir(): string {
    return join(this.ctx.config.uploadDir, "thumbs");
  }

  /** Адрес свежего превью канала или `null`. */
  url(username: string): string | null {
    const at = this.captured.get(username);
    if (at === undefined || this.now() - at > Thumbnails.STALE_MS) return null;
    return `${this.ctx.config.publicUrl}/media/thumbs/${username}.jpg?v=${Math.floor(at / 1000)}`;
  }

  /** Снимает кадры эфиров, которым пора обновиться. Вызывается сервером по таймеру. */
  async refresh(): Promise<void> {
    const live = await this.ctx.db.rows<{ username: string; live_since: Date }>(
      `SELECT u.username, c.live_since FROM channels c JOIN users u ON u.id = c.user_id
       WHERE c.live_since IS NOT NULL AND c.paused_at IS NULL AND u.banned_at IS NULL`,
    );
    const now = this.now();
    const due = live
      .filter(({ username, live_since }) => {
        if (this.running.has(username)) return false;
        const last = this.captured.get(username);
        return last === undefined ? now - live_since.getTime() >= Thumbnails.FIRST_DELAY_MS : now - last >= Thumbnails.INTERVAL_MS;
      })
      .map((row) => row.username);
    // Кто закончил эфир — превью больше не отдаём.
    const liveNames = new Set(live.map((row) => row.username));
    for (const username of this.captured.keys()) {
      if (!liveNames.has(username)) this.captured.delete(username);
    }
    if (!due.length) return;
    await mkdir(this.dir, { recursive: true });
    for (let i = 0; i < due.length; i += Thumbnails.PARALLEL) {
      await Promise.all(due.slice(i, i + Thumbnails.PARALLEL).map((username) => this.take(username)));
    }
  }

  private async take(username: string): Promise<void> {
    this.running.add(username);
    const file = join(this.dir, `${username}.jpg`);
    const temp = join(this.dir, `${username}.tmp.jpg`);
    try {
      // Сначала во временный файл: зритель никогда не получит наполовину записанную картинку.
      if (await this.capture(username, temp)) {
        await rename(temp, file);
        this.captured.set(username, this.now());
      } else {
        await unlink(temp).catch(() => undefined);
      }
    } finally {
      this.running.delete(username);
    }
  }
}
