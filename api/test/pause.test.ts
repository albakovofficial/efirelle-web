import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createTestApp, registerUser, type TestApp, type TestUser } from "./helpers.js";

describe("Пауза эфира", () => {
  let t: TestApp;
  let streamer: TestUser;

  const watch = async () => (await t.app.inject({ method: "GET", url: "/api/channels/away/watch" })).json();

  before(async () => {
    t = await createTestApp();
    t.ctx.config.liveGraceSeconds = 300;
    streamer = await registerUser(t.app, { username: "away" });
    await t.app.inject({ method: "POST", url: "/api/internal/media/ready?path=live/away" });
  });
  after(() => t.close());

  it("обрыв не завершает эфир, а ставит его на паузу", async () => {
    const before = await watch();
    await t.app.inject({ method: "POST", url: "/api/internal/media/not-ready?path=live/away" });
    const paused = await watch();
    assert.equal(paused.stream.paused, true);
    assert.equal(paused.stream.id, before.stream.id);
  });

  it("автор вернулся — тот же эфир продолжается без новых уведомлений", async () => {
    const pushesBefore = t.pushes.length;
    const sessionId = (await watch()).stream.id;
    await t.app.inject({ method: "POST", url: "/api/internal/media/ready?path=live/away" });
    const resumed = await watch();
    assert.equal(resumed.stream.paused, false);
    assert.equal(resumed.stream.id, sessionId);
    assert.equal(t.pushes.length, pushesBefore);
  });

  it("не вернулся за отведённое время — эфир завершается", async () => {
    await t.app.inject({ method: "POST", url: "/api/internal/media/not-ready?path=live/away" });
    await t.ctx.db.pool.query("UPDATE channels SET paused_at = now() - interval '10 minutes' WHERE user_id = $1", [streamer.id]);
    await t.services.live.finishExpiredPauses();
    assert.equal((await watch()).stream, null);
  });
});
