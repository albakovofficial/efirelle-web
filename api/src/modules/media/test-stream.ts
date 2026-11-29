import { spawn, type ChildProcess } from "node:child_process";
import { existsSync } from "node:fs";
import type { AppContext } from "../../context.js";
import { hashPassword, randomToken } from "../../lib/crypto.js";

/** Канал круглосуточного тестового эфира. */
export const TEST_STREAM_USERNAME = "efirelle_test";
const RTMP = "rtmp://127.0.0.1:1935";
const FONT = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf";
/** Через сколько перезапустить ffmpeg, если он завершился (перезапуск медиасервера, сбой). */
const RESTART_DELAY_MS = 5_000;

/**
 * Тестовый эфир 24/7 для проверки плеера, чата, мини-плеера и уведомлений: сервер сам публикует
 * настроечную таблицу с часами (по Москве) и тихим щелчком раз в секунду — по нему видно, отстаёт ли звук.
 * Включается переменной TEST_STREAM=1; канал «Тестовый эфир» создаётся сам при первом запуске.
 * На медиасервере этот эфир не записывается, чтобы не занимать диск.
 */
export class TestStream {
  private child: ChildProcess | null = null;
  private restartTimer: NodeJS.Timeout | null = null;
  private stopped = false;

  constructor(private readonly ctx: AppContext) {}

  async start(): Promise<void> {
    this.stopped = false;
    const key = await this.ensureChannel();
    this.run(key);
  }

  stop(): void {
    this.stopped = true;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = null;
    this.child?.kill("SIGTERM");
    this.child = null;
  }

  /** Канал тестового эфира: есть — берём его ключ, нет — создаём аккаунт без возможности войти. */
  private async ensureChannel(): Promise<string> {
    const existing = await this.ctx.db.one<{ stream_key: string }>(
      "SELECT c.stream_key FROM channels c JOIN users u ON u.id = c.user_id WHERE u.username = $1",
      [TEST_STREAM_USERNAME],
    );
    if (existing) return existing.stream_key;
    const key = randomToken(18);
    const passwordHash = await hashPassword(randomToken(32));
    await this.ctx.db.transaction(async (client) => {
      const { rows } = await client.query<{ id: string }>(
        `INSERT INTO users (email, password_hash, username, display_name, tone)
         VALUES ('test-stream@efirelle.ru', $1, $2, 'Тестовый эфир', 'lavender') RETURNING id`,
        [passwordHash, TEST_STREAM_USERNAME],
      );
      await client.query(
        `INSERT INTO channels (user_id, stream_key, title, category_id, tags)
         VALUES ($1, $2, 'Тестовый эфир 24/7 — проверка плеера и чата', 'talk', ARRAY['тест'])`,
        [rows[0]!.id, key],
      );
    });
    return key;
  }

  private run(key: string): void {
    if (this.stopped) return;
    const child = spawn("ffmpeg", this.args(key), { stdio: "ignore", env: { ...process.env, TZ: "Europe/Moscow" } });
    this.child = child;
    const again = () => {
      if (this.child !== child) return;
      this.child = null;
      if (this.stopped) return;
      this.restartTimer = setTimeout(() => this.run(key), RESTART_DELAY_MS);
    };
    child.on("exit", again);
    child.on("error", again);
  }

  private args(key: string): string[] {
    const text = (value: string, size: number, y: string) =>
      `drawtext=fontfile=${FONT}:text='${value}':fontsize=${size}:fontcolor=white:box=1:boxcolor=black@0.55:boxborderw=14:x=(w-text_w)/2:y=${y}`;
    const overlay = existsSync(FONT)
      ? [
          text("Efirelle · тестовый эфир", 40, "48"),
          // %X — время ЧЧ:ММ:СС; двоеточие внутри %{…} экранируется для фильтра.
          text("%{localtime\\:%X}", 72, "h-text_h-56"),
        ].join(",")
      : "null";
    return [
      "-hide_banner", "-loglevel", "error", "-re",
      "-f", "lavfi", "-i", "testsrc2=size=1280x720:rate=30",
      // Щелчок 880 Гц длиной 60 мс в начале каждой секунды.
      "-f", "lavfi", "-i", "aevalsrc=0.2*sin(2*PI*880*t)*lt(mod(t\\,1)\\,0.06):s=48000:c=stereo",
      "-vf", overlay,
      "-c:v", "libx264", "-preset", "veryfast", "-tune", "zerolatency", "-pix_fmt", "yuv420p",
      "-b:v", "1200k", "-maxrate", "1500k", "-bufsize", "3000k",
      "-g", "60", "-keyint_min", "60", "-sc_threshold", "0",
      "-c:a", "aac", "-b:a", "96k",
      "-f", "flv", `${RTMP}/live/${TEST_STREAM_USERNAME}?key=${key}`,
    ];
  }
}
