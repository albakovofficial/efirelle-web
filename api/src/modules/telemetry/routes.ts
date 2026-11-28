import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context.js";
import { notFound, parse } from "../../lib/http.js";
import { requireAdmin } from "../auth/sessions.js";

/**
 * Сбои и простая аналитика приложения. Без рекламы и отслеживания: идентификатор установки случайный,
 * события — только из списка ниже. Нужны, чтобы узнавать о падениях и видеть, где люди бросают путь
 * «открыл → зарегистрировался → подписался → посмотрел → вышел в эфир».
 */
export const EVENT_NAMES = [
  "app_open",
  "onboarding_completed",
  "onboarding_skipped",
  "sign_up",
  "sign_in",
  "follow",
  "share",
  "watch_start",
  "audio_only",
  "broadcast_start",
  "clip_created",
] as const;

/** Сколько дней храним события. */
const EVENTS_RETENTION_DAYS = 180;

const propValue = z.union([z.string().max(100), z.number().finite(), z.boolean()]);
const client = {
  installId: z.string().uuid(),
  platform: z.enum(["ios", "web"]),
  appVersion: z.string().trim().min(1).max(20),
};

const eventsBody = z.object({
  ...client,
  events: z
    .array(
      z.object({
        name: z.enum(EVENT_NAMES),
        at: z.string().datetime(),
        props: z.record(z.string().max(40), propValue).refine((p) => Object.keys(p).length <= 10).default({}),
      }),
    )
    .min(1)
    .max(50),
});

const diagnosticsBody = z.object({
  ...client,
  osVersion: z.string().trim().min(1).max(40),
  device: z.string().trim().min(1).max(40),
  reports: z
    .array(
      z.object({
        kind: z.enum(["crash", "hang", "cpu", "disk", "launch"]),
        summary: z.string().trim().min(1).max(300),
        payload: z.record(z.unknown()),
      }),
    )
    .min(1)
    .max(10),
});

const healthQuery = z.object({ days: z.coerce.number().int().min(1).max(90).default(7) });

/** Время события из приложения: не из будущего и не старше недели (очередь могла копиться без сети). */
function clampTime(iso: string): Date {
  const at = new Date(iso).getTime();
  const now = Date.now();
  return new Date(Math.min(now, Math.max(at, now - 7 * 86_400_000)));
}

export function registerTelemetryRoutes(app: FastifyInstance, ctx: AppContext): void {
  app.post("/api/app/events", { config: { rateLimit: { max: 60, timeWindow: "1 minute" } } }, async (request) => {
    const body = parse(eventsBody, request.body);
    const userId = request.viewer?.id ?? null;
    const values: unknown[] = [];
    const rows = body.events.map((event, i) => {
      values.push(body.installId, userId, event.name, event.props, body.platform, body.appVersion, clampTime(event.at));
      const o = i * 7;
      return `($${o + 1}, $${o + 2}, $${o + 3}, $${o + 4}, $${o + 5}, $${o + 6}, $${o + 7})`;
    });
    await ctx.db.pool.query(
      `INSERT INTO app_events (install_id, user_id, name, props, platform, app_version, occurred_at) VALUES ${rows.join(", ")}`,
      values,
    );
    // Изредка чистим старое, чтобы таблица не росла бесконечно.
    if (Math.random() < 0.01) {
      await ctx.db.pool.query(`DELETE FROM app_events WHERE received_at < now() - make_interval(days => $1)`, [EVENTS_RETENTION_DAYS]);
    }
    return { ok: true };
  });

  app.post(
    "/api/app/diagnostics",
    { bodyLimit: 1024 * 1024, config: { rateLimit: { max: 10, timeWindow: "1 minute" } } },
    async (request) => {
      const body = parse(diagnosticsBody, request.body);
      const userId = request.viewer?.id ?? null;
      for (const report of body.reports) {
        await ctx.db.pool.query(
          `INSERT INTO app_diagnostics (install_id, user_id, kind, summary, payload, platform, app_version, os_version, device)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)`,
          [body.installId, userId, report.kind, report.summary, report.payload, body.platform, body.appVersion, body.osVersion, body.device],
        );
      }
      return { ok: true };
    },
  );

  /** Здоровье приложения для админки: сбои по версиям, последние отчёты и воронка. */
  app.get("/api/admin/app-health", async (request) => {
    requireAdmin(request);
    const { days } = parse(healthQuery, request.query);

    const [byVersion, recent, funnel, events] = await Promise.all([
      ctx.db.rows<{ app_version: string; kind: string; count: number; devices: number }>(
        `SELECT app_version, kind, count(*)::int AS count, count(DISTINCT install_id)::int AS devices
         FROM app_diagnostics WHERE received_at > now() - make_interval(days => $1)
         GROUP BY app_version, kind ORDER BY count DESC LIMIT 50`,
        [days],
      ),
      ctx.db.rows<{ id: string; kind: string; summary: string; app_version: string; os_version: string; device: string; received_at: Date }>(
        `SELECT id::text, kind, summary, app_version, os_version, device, received_at
         FROM app_diagnostics ORDER BY received_at DESC LIMIT 30`,
      ),
      ctx.db.one<{ opened: number; signed_up: number; followed: number; watched: number; broadcast: number }>(
        `SELECT count(DISTINCT install_id) FILTER (WHERE name = 'app_open')::int AS opened,
                count(DISTINCT install_id) FILTER (WHERE name = 'sign_up')::int AS signed_up,
                count(DISTINCT install_id) FILTER (WHERE name = 'follow')::int AS followed,
                count(DISTINCT install_id) FILTER (WHERE name = 'watch_start')::int AS watched,
                count(DISTINCT install_id) FILTER (WHERE name = 'broadcast_start')::int AS broadcast
         FROM app_events WHERE occurred_at > now() - make_interval(days => $1)`,
        [days],
      ),
      ctx.db.rows<{ name: string; count: number; installs: number }>(
        `SELECT name, count(*)::int AS count, count(DISTINCT install_id)::int AS installs
         FROM app_events WHERE occurred_at > now() - make_interval(days => $1)
         GROUP BY name ORDER BY count DESC`,
        [days],
      ),
    ]);

    return {
      days,
      crashesByVersion: byVersion.map((r) => ({ appVersion: r.app_version, kind: r.kind, count: r.count, devices: r.devices })),
      recentReports: recent.map((r) => ({
        id: r.id,
        kind: r.kind,
        summary: r.summary,
        appVersion: r.app_version,
        osVersion: r.os_version,
        device: r.device,
        receivedAt: r.received_at.toISOString(),
      })),
      funnel: {
        opened: funnel?.opened ?? 0,
        signedUp: funnel?.signed_up ?? 0,
        followed: funnel?.followed ?? 0,
        watched: funnel?.watched ?? 0,
        broadcast: funnel?.broadcast ?? 0,
      },
      events: events.map((e) => ({ name: e.name, count: e.count, installs: e.installs })),
    };
  });

  /** Полный отчёт о сбое — стек вызовов, как его прислала система. */
  app.get<{ Params: { id: string } }>("/api/admin/app-diagnostics/:id", async (request) => {
    requireAdmin(request);
    const row = await ctx.db.one<{ payload: unknown }>("SELECT payload FROM app_diagnostics WHERE id = $1", [request.params.id]);
    if (!row) throw notFound("Отчёт не найден");
    return { payload: row.payload };
  });
}
