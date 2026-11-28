import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createTestApp, registerUser, streamKey, type TestApp, type TestUser } from "./helpers.js";

describe("Конец эфира: OBS и приложение", () => {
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
  const stream = async (user: TestUser) =>
    (await t.app.inject({ method: "GET", url: `/api/channels/${user.username}/watch` })).json().stream as { paused: boolean } | null;
  const pausedAgo = (user: TestUser, seconds: number) =>
    t.ctx.db.pool.query("UPDATE channels SET paused_at = now() - make_interval(secs => $2) WHERE user_id = $1", [user.id, seconds]);

  before(async () => {
    t = await createTestApp();
    t.ctx.config.liveGraceSeconds = 300;
    t.ctx.config.externalGraceSeconds = 20;
    obs = await registerUser(t.app, { username: "obs_user" });
    phone = await registerUser(t.app, { username: "phone_user" });
  });
  after(() => t.close());

  it("ключ проверяется, источник запоминается", async () => {
    assert.equal((await publish(obs)).statusCode, 200);
    assert.equal((await publish(phone, "&source=app")).statusCode, 200);
    const rows = await t.ctx.db.rows<{ username: string; publish_source: string }>(
      "SELECT u.username, c.publish_source FROM channels c JOIN users u ON u.id = c.user_id WHERE u.username IN ('obs_user', 'phone_user') ORDER BY u.username",
    );
    assert.deepEqual(rows.map((r) => r.publish_source), ["obs", "app"]);
  });

  it("остановили трансляцию в OBS — эфир заканчивается через ~20 секунд, а не через 5 минут", async () => {
    await t.app.inject({ method: "POST", url: "/api/internal/media/ready?path=live/obs_user" });
    await t.app.inject({ method: "POST", url: "/api/internal/media/not-ready?path=live/obs_user" });
    assert.equal((await stream(obs))?.paused, true);
    await pausedAgo(obs, 10);
    await t.services.live.finishExpiredPauses();
    assert.equal((await stream(obs))?.paused, true);
    await pausedAgo(obs, 25);
    await t.services.live.finishExpiredPauses();
    assert.equal(await stream(obs), null);
  });

  it("из приложения ждём автора дольше: звонок или потеря сети не заканчивают эфир", async () => {
    await t.app.inject({ method: "POST", url: "/api/internal/media/ready?path=live/phone_user" });
    await t.app.inject({ method: "POST", url: "/api/internal/media/not-ready?path=live/phone_user" });
    await pausedAgo(phone, 25);
    await t.services.live.finishExpiredPauses();
    assert.equal((await stream(phone))?.paused, true);
    await pausedAgo(phone, 400);
    await t.services.live.finishExpiredPauses();
    assert.equal(await stream(phone), null);
  });
});
