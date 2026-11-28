import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { auth, createTestApp, registerUser, type TestApp, type TestUser } from "./helpers.js";

describe("Журнал действий студии", () => {
  let t: TestApp;
  let author: TestUser;
  let fan: TestUser;

  const activity = async () => (await t.app.inject({ method: "GET", url: "/api/studio/activity", headers: auth(author) })).json();

  before(async () => {
    t = await createTestApp();
    author = await registerUser(t.app, { username: "journal_author" });
    fan = await registerUser(t.app, { displayName: "Фанат" });
  });
  after(() => t.close());

  it("пусто, пока ничего не происходило", async () => {
    assert.deepEqual(await activity(), { items: [], newFollowers: 0 });
  });

  it("подписка появляется в журнале и в счётчике «новых за эфир»", async () => {
    await t.app.inject({ method: "POST", url: "/api/internal/media/ready?path=live/journal_author" });
    await t.app.inject({ method: "PUT", url: "/api/channels/journal_author/follow", headers: auth(fan) });
    const body = await activity();
    assert.equal(body.items[0].kind, "follow");
    assert.equal(body.items[0].who, "Фанат");
    assert.equal(body.newFollowers, 1);
  });

  it("только для вошедшего автора", async () => {
    assert.equal((await t.app.inject({ method: "GET", url: "/api/studio/activity" })).statusCode, 401);
  });
});

describe("«Завершить эфир» в студии", () => {
  let t: TestApp;
  let author: TestUser;
  const end = () => t.app.inject({ method: "POST", url: "/api/studio/end", headers: auth(author), payload: {} });
  const live = async () => (await t.app.inject({ method: "GET", url: "/api/me/live", headers: auth(author) })).json();

  before(async () => {
    t = await createTestApp();
    t.ctx.config.liveGraceSeconds = 300;
    author = await registerUser(t.app, { username: "ender" });
  });
  after(() => t.close());

  it("пока видео идёт — просим остановить в OBS", async () => {
    await t.app.inject({ method: "POST", url: "/api/internal/media/ready?path=live/ender" });
    const response = await end();
    assert.equal(response.statusCode, 409);
    assert.equal((await live()).live, true);
  });

  it("эфир на паузе — завершается сразу", async () => {
    await t.app.inject({ method: "POST", url: "/api/internal/media/not-ready?path=live/ender" });
    assert.equal((await live()).paused, true);
    assert.equal((await end()).statusCode, 200);
    assert.equal((await live()).live, false);
  });

  it("кнопка «Завершить» в приложении (force) — эфир окончен, даже пока видео идёт", async () => {
    await t.app.inject({ method: "POST", url: "/api/internal/media/ready?path=live/ender" });
    const response = await t.app.inject({ method: "POST", url: "/api/studio/end", headers: auth(author), payload: { force: true } });
    assert.equal(response.statusCode, 200);
    assert.equal((await live()).live, false);
  });
});
