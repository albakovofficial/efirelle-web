import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { auth, createTestApp, registerUser, type TestApp, type TestUser } from "./helpers.js";

describe("Свой эфир: кнопка «В эфире» на сайте и в приложении", () => {
  let t: TestApp;
  let author: TestUser;

  const status = async () => (await t.app.inject({ method: "GET", url: "/api/me/live", headers: auth(author) })).json();

  before(async () => {
    t = await createTestApp();
    author = await registerUser(t.app, { username: "obs_author" });
  });
  after(() => t.close());

  it("пока эфира нет — не в эфире", async () => {
    assert.deepEqual(await status(), { live: false, since: null, seconds: null, paused: false });
  });

  it("OBS начал эфир — в эфире и с какого времени", async () => {
    await t.app.inject({ method: "POST", url: "/api/internal/media/ready?path=live/obs_author" });
    const body = await status();
    assert.equal(body.live, true);
    assert.equal(body.paused, false);
    assert.ok(Date.now() - new Date(body.since).getTime() < 60_000);
    assert.ok(body.seconds >= 0 && body.seconds < 60);
  });

  it("гостю — нужно войти", async () => {
    assert.equal((await t.app.inject({ method: "GET", url: "/api/me/live" })).statusCode, 401);
  });
});
