import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { auth, createTestApp, registerUser, streamKey, type TestApp, type TestUser } from "./helpers.js";

describe("Конец эфира: только когда остановили", () => {
  let t: TestApp;
  let obs: TestUser;
  let phone: TestUser;

  const publish = async (user: TestUser, extra = "") => {
    const key = await streamKey(t.app, user);
    return t.app.inject({
      method: "POST",
      url: "/api/internal/media/auth",
      payload: { action: "publish", path: `live/${user.username}`, query: `key=${key}${extra}` },
    });
  };
  const ready = (user: TestUser) => t.app.inject({ method: "POST", url: `/api/internal/media/ready?path=live/${user.username}` });
  const notReady = (user: TestUser) => t.app.inject({ method: "POST", url: `/api/internal/media/not-ready?path=live/${user.username}` });
  const stream = async (user: TestUser) =>
    (await t.app.inject({ method: "GET", url: `/api/channels/${user.username}/watch` })).json().stream as { paused: boolean } | null;

  before(async () => {
    t = await createTestApp();
    t.ctx.config.liveGraceSeconds = 600;
    obs = await registerUser(t.app, { username: "obs_user" });
    phone = await registerUser(t.app, { username: "phone_user" });
  });
  after(() => t.close());

  it("источник эфира запоминается при проверке ключа", async () => {
    assert.equal((await publish(obs)).statusCode, 200);
    assert.equal((await publish(phone, "&source=app")).statusCode, 200);
    const rows = await t.ctx.db.rows<{ publish_source: string }>(
      "SELECT c.publish_source FROM channels c JOIN users u ON u.id = c.user_id WHERE u.username IN ('obs_user', 'phone_user') ORDER BY u.username",
    );
    assert.deepEqual(rows.map((r) => r.publish_source), ["obs", "app"]);
  });

  it("OBS: запуск — эфир сразу; «Остановить трансляцию» (видео шло до конца) — эфир окончен сразу", async () => {
    await ready(obs);
    assert.equal((await stream(obs))?.paused, false);
    t.services.live.noteData("obs_user");
    await notReady(obs);
    assert.equal(await stream(obs), null);
  });

  it("OBS: пропал интернет (видео перестало приходить заранее) — пауза, вернулся — эфир продолжается", async () => {
    await ready(obs);
    t.services.live.noteData("obs_user", Date.now() - 12_000);
    await notReady(obs);
    assert.equal((await stream(obs))?.paused, true);
    await ready(obs);
    assert.equal((await stream(obs))?.paused, false);
  });

  it("приложение: свернули, звонок, нет сети — всегда пауза, даже если видео шло до конца", async () => {
    await ready(phone);
    t.services.live.noteData("phone_user");
    await notReady(phone);
    assert.equal((await stream(phone))?.paused, true);
  });

  it("приложение: кнопка «Завершить» заканчивает эфир сразу", async () => {
    const response = await t.app.inject({ method: "POST", url: "/api/studio/end", headers: auth(phone), payload: { force: true } });
    assert.equal(response.statusCode, 200);
    assert.equal(await stream(phone), null);
  });

  it("автор так и не вернулся за 10 минут — эфир завершается", async () => {
    await ready(phone);
    await notReady(phone);
    await t.ctx.db.pool.query("UPDATE channels SET paused_at = now() - interval '11 minutes' WHERE user_id = $1", [phone.id]);
    await t.services.live.finishExpiredPauses();
    assert.equal(await stream(phone), null);
  });
});
