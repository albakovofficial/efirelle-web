import type { FastifyInstance } from "fastify";
import { z } from "zod";
import type { AppContext } from "../../context.js";
import { randomToken } from "../../lib/crypto.js";
import { badRequest, conflict, notFound, parse } from "../../lib/http.js";
import { isTextAllowed } from "../../lib/profanity.js";
import { requireViewer } from "../auth/sessions.js";
import type { ChannelRepository } from "../channels/repository.js";
import type { ChatService } from "../chat/service.js";
import type { MomentService } from "../moments/service.js";
import type { PredictionService } from "../predictions/service.js";
import type { ProfileService } from "../profile/service.js";
import type { LiveService } from "../media/service.js";
import type { ModerationService } from "../moderation/service.js";
import type { ScheduleService } from "../schedule/service.js";

const cleanText = (max: number, message: string) =>
  z
    .string()
    .trim()
    .min(1, message)
    .max(max, `Не длиннее ${max} символов`)
    .refine(isTextAllowed, "Текст нарушает правила сообщества");

const settingsBody = z.object({
  title: z.string().trim().max(140, "Название — до 140 символов").refine(isTextAllowed, "Название нарушает правила сообщества"),
  categoryId: z.string().max(40),
  tags: z.array(z.string().trim().min(1).max(24).refine(isTextAllowed, "Тег нарушает правила")).max(5, "Не больше 5 тегов"),
});
const predictionBody = z.object({
  question: cleanText(120, "Задайте вопрос"),
  outcomes: z.array(cleanText(40, "Заполните вариант")).min(2, "Нужно два варианта").max(4, "Не больше 4 вариантов"),
  durationSeconds: z.number().int().min(30, "Минимум 30 секунд").max(1800, "Максимум 30 минут"),
});
const resolveBody = z.object({ outcomeId: z.string().regex(/^\d+$/) });
const momentBody = z.object({ text: cleanText(140, "Опишите момент") });
const banBody = z.object({
  username: z.string().trim().toLowerCase().max(24),
  minutes: z.number().int().min(1).max(60 * 24 * 30).nullable(),
});
const raidBody = z.object({ target: z.string().trim().toLowerCase().max(24) });
const recordingsBody = z.object({ save: z.boolean() });

/** Студия автора: настройки эфира, ключ для OBS, прогнозы, моменты, модерация, рейды. */
export function registerStudioRoutes(
  app: FastifyInstance,
  ctx: AppContext,
  channels: ChannelRepository,
  services: {
    predictions: PredictionService;
    moments: MomentService;
    chat: ChatService;
    profile: ProfileService;
    schedule: ScheduleService;
    moderation: ModerationService;
    live: LiveService;
  },
): void {
  const { predictions, moments, chat, profile, schedule, moderation, live } = services;
  /**
   * Журнал действий студии: подписки, клипы зрителей, жалобы в чате, моменты и завершённые прогнозы за 30 дней,
   * новые сначала. И сколько подписались за текущий эфир — для счётчика сверху.
   */
  app.get("/api/studio/activity", async (request) => {
    const viewer = requireViewer(request);
    const items = await ctx.db.rows<{ kind: string; id: string; who: string | null; text: string | null; at: Date }>(
      `SELECT * FROM (
         SELECT 'follow' AS kind, 'f-' || f.follower_id AS id, u.display_name AS who, NULL::text AS text, f.created_at AS at
           FROM follows f JOIN users u ON u.id = f.follower_id WHERE f.channel_id = $1
         UNION ALL
         SELECT 'clip', 'c-' || c.id, cu.display_name, c.title, c.created_at
           FROM clips c LEFT JOIN users cu ON cu.id = c.creator_id WHERE c.channel_id = $1 AND c.status <> 'failed'
         UNION ALL
         SELECT 'report', 'r-' || r.id, t.display_name, r.reason, r.created_at
           FROM reports r JOIN users t ON t.id = r.target_user_id WHERE r.channel_id = $1
         UNION ALL
         SELECT m.kind, 'm-' || m.id, NULL, m.text, m.created_at FROM moments m WHERE m.channel_id = $1
         UNION ALL
         SELECT 'predictionEnded', 'p-' || p.id, NULL, p.question, p.closes_at
           FROM predictions p WHERE p.channel_id = $1 AND p.winning_outcome_id IS NOT NULL
       ) activity
       WHERE at > now() - interval '30 days'
       ORDER BY at DESC LIMIT 40`,
      [viewer.id],
    );
    const session = await ctx.db.one<{ new_followers: number }>(
      `SELECT count(f.follower_id)::int AS new_followers FROM channels c
       LEFT JOIN follows f ON f.channel_id = c.user_id AND c.live_since IS NOT NULL AND f.created_at >= c.live_since
       WHERE c.user_id = $1`,
      [viewer.id],
    );
    return {
      items: items.map((item) => ({ kind: item.kind, id: item.id, who: item.who, text: item.text, at: item.at.toISOString() })),
      newFollowers: session?.new_followers ?? 0,
    };
  });

  /**
   * «Завершить эфир». С сайта: пока OBS шлёт видео, эфир завершает только OBS («Остановить трансляцию») —
   * иначе он тут же переподключится; эфир на паузе завершается сразу. Приложение, остановив камеру,
   * передаёт force: эфир заканчивается сразу, а не встаёт на паузу.
   */
  app.post("/api/studio/end", async (request) => {
    const viewer = requireViewer(request);
    const { force } = parse(z.object({ force: z.boolean().default(false) }), request.body ?? {});
    const row = await ctx.db.one<{ live_since: Date | null; paused_at: Date | null }>(
      "SELECT live_since, paused_at FROM channels WHERE user_id = $1",
      [viewer.id],
    );
    if (!row?.live_since) return { ok: true };
    if (!row.paused_at && !force) throw conflict("Эфир ещё идёт: нажмите «Остановить трансляцию» в OBS или в приложении", "still_publishing");
    await live.stop(viewer.username);
    return { ok: true };
  });

  app.get("/api/studio", async (request) => {
    const viewer = requireViewer(request);
    const channel = await channels.byId(viewer.id);
    if (!channel) throw notFound("Канал не найден");
    const key = await ctx.db.one<{ stream_key: string }>("SELECT stream_key FROM channels WHERE user_id = $1", [viewer.id]);
    const bans = await ctx.db.rows<{ username: string; display_name: string; until: Date | null }>(
      `SELECT u.username, u.display_name, b.until FROM chat_bans b JOIN users u ON u.id = b.user_id
       WHERE b.channel_id = $1 AND (b.until IS NULL OR b.until > now()) ORDER BY b.created_at DESC`,
      [viewer.id],
    );
    return {
      ...channels.toStatus(channel),
      settings: { title: channel.title, categoryId: channel.category_id, tags: channel.tags },
      saveRecordings: (await ctx.db.one<{ save_recordings: boolean }>("SELECT save_recordings FROM channels WHERE user_id = $1", [viewer.id]))!
        .save_recordings,
      ingest: {
        server: ctx.config.rtmpUrl,
        // OBS: «Сервер» — server, «Ключ потока» — streamKey.
        streamKey: `${viewer.username}?key=${key!.stream_key}`,
      },
      prediction: await predictions.current(viewer.id, viewer.id),
      bans: bans.map((b) => ({ slug: b.username, name: b.display_name, until: b.until?.toISOString() ?? null })),
      about: await profile.about(viewer.id),
      emotes: await profile.emotes(viewer.id),
      schedule: await schedule.ofChannel(viewer.id, viewer.id),
      moderation: await moderation.settings(viewer.id),
    };
  });

  app.patch("/api/studio", async (request) => {
    const viewer = requireViewer(request);
    const body = parse(settingsBody, request.body);
    const category = await ctx.db.one("SELECT 1 FROM categories WHERE id = $1", [body.categoryId]);
    if (!category) throw badRequest("Нет такой категории");
    await ctx.db.pool.query("UPDATE channels SET title = $1, category_id = $2, tags = $3 WHERE user_id = $4", [
      body.title,
      body.categoryId,
      [...new Set(body.tags)],
      viewer.id,
    ]);
    return channels.toStatus((await channels.byId(viewer.id))!);
  });

  /**
   * «Сохранять эфиры»: включено — после эфира остаётся запись (3 дня), зрители пересматривают и перематывают её.
   * Переключили во время эфира — решение действует и на него.
   */
  app.put("/api/studio/recordings", async (request) => {
    const viewer = requireViewer(request);
    const { save } = parse(recordingsBody, request.body);
    await ctx.db.transaction(async (client) => {
      await client.query("UPDATE channels SET save_recordings = $1 WHERE user_id = $2", [save, viewer.id]);
      await client.query(
        `UPDATE stream_sessions SET save_recording = $1
         WHERE id = (SELECT current_session_id FROM channels WHERE user_id = $2 AND live_since IS NOT NULL)`,
        [save, viewer.id],
      );
    });
    return { saveRecordings: save };
  });

  /** Новый ключ эфира: старый сразу перестаёт работать. */
  app.post("/api/studio/stream-key", async (request) => {
    const viewer = requireViewer(request);
    const key = randomToken(18);
    await ctx.db.pool.query("UPDATE channels SET stream_key = $1 WHERE user_id = $2", [key, viewer.id]);
    return { streamKey: `${viewer.username}?key=${key}` };
  });

  app.post("/api/studio/predictions", async (request, reply) => {
    const viewer = requireViewer(request);
    const body = parse(predictionBody, request.body);
    reply.code(201);
    return { prediction: await predictions.create(viewer.id, body.question, body.outcomes, body.durationSeconds) };
  });

  app.post<{ Params: { id: string } }>("/api/studio/predictions/:id/resolve", async (request) => {
    const viewer = requireViewer(request);
    const { outcomeId } = parse(resolveBody, request.body);
    return { prediction: await predictions.resolve(viewer.id, request.params.id, outcomeId) };
  });

  app.post<{ Params: { id: string } }>("/api/studio/predictions/:id/cancel", async (request) => {
    const viewer = requireViewer(request);
    return { prediction: await predictions.cancel(viewer.id, request.params.id) };
  });

  app.post("/api/studio/moments", async (request, reply) => {
    const viewer = requireViewer(request);
    const { text } = parse(momentBody, request.body);
    const moment = await moments.create(viewer.id, "highlight", text);
    if (!moment) throw badRequest("Отмечать моменты можно только во время эфира", "not_live");
    reply.code(201);
    return { moment };
  });

  app.post("/api/studio/bans", async (request) => {
    const viewer = requireViewer(request);
    const body = parse(banBody, request.body);
    const target = await ctx.db.one<{ id: string }>("SELECT id FROM users WHERE username = $1", [body.username]);
    if (!target) throw notFound("Пользователь не найден");
    await chat.ban(viewer.id, target.id, body.minutes);
    return { ok: true };
  });

  app.delete<{ Params: { username: string } }>("/api/studio/bans/:username", async (request) => {
    const viewer = requireViewer(request);
    const target = await ctx.db.one<{ id: string }>("SELECT id FROM users WHERE username = $1", [request.params.username.toLowerCase()]);
    if (target) await chat.unban(viewer.id, target.id);
    return { ok: true };
  });

  /** Рейд: зрители эфира переходят на другой идущий эфир, у него появляется момент «Рейд». */
  app.post("/api/studio/raid", async (request) => {
    const viewer = requireViewer(request);
    const { target } = parse(raidBody, request.body);
    const source = await channels.byId(viewer.id);
    const destination = await channels.bySlug(target);
    if (!source?.live_since) throw badRequest("Рейд возможен только во время эфира", "not_live");
    if (!destination?.live_since) throw badRequest("Этот канал сейчас не в эфире", "target_offline");
    if (destination.id === source.id) throw badRequest("Нельзя рейдить себя");

    const viewers = ctx.hub.viewers(source.id);
    ctx.hub.broadcast(source.id, { type: "raid", target: destination.username, targetName: destination.display_name });
    await moments.create(destination.id, "raid", `${source.display_name} привёл(а) зрителей: ${viewers}`);
    return { ok: true, viewers };
  });
}
