import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { auth, createTestApp, registerUser, type TestApp, type TestUser } from "./helpers.js";

describe("Сбои и аналитика приложения", () => {
  let t: TestApp;
  let admin: TestUser;
  let user: TestUser;
  const installId = randomUUID().toUpperCase(); // iOS отдаёт UUID заглавными
  const client = { installId, platform: "ios", appVersion: "1.0 (42)" };

  const health = async () => (await t.app.inject({ method: "GET", url: "/api/admin/app-health", headers: auth(admin) })).json();

  before(async () => {
    t = await createTestApp();
    admin = await registerUser(t.app, { email: "admin@efirelle.test" });
    user = await registerUser(t.app);
  });
  after(() => t.close());

  it("события принимаются пачкой и попадают в воронку", async () => {
    const now = new Date().toISOString();
    const response = await t.app.inject({
      method: "POST",
      url: "/api/app/events",
      headers: auth(user),
      payload: {
        ...client,
        events: [
          { name: "app_open", at: now },
          { name: "sign_up", at: now },
          { name: "follow", at: now, props: { source: "onboarding" } },
          { name: "follow", at: now },
        ],
      },
    });
    assert.equal(response.statusCode, 200);
    const body = await health();
    assert.equal(body.funnel.opened, 1);
    assert.equal(body.funnel.signedUp, 1);
    assert.equal(body.funnel.followed, 1);
    assert.equal(body.funnel.broadcast, 0);
    const follow = body.events.find((e: { name: string }) => e.name === "follow");
    assert.deepEqual(follow, { name: "follow", count: 2, installs: 1 });
    const row = await t.ctx.db.one<{ user_id: string }>("SELECT user_id FROM app_events WHERE name = 'sign_up'");
    assert.equal(row?.user_id, user.id);
  });

  it("гость тоже может отправить события; неизвестное событие — 400", async () => {
    const ok = await t.app.inject({
      method: "POST",
      url: "/api/app/events",
      payload: { ...client, events: [{ name: "watch_start", at: new Date().toISOString() }] },
    });
    assert.equal(ok.statusCode, 200);
    const unknown = await t.app.inject({
      method: "POST",
      url: "/api/app/events",
      payload: { ...client, events: [{ name: "ad_click", at: new Date().toISOString() }] },
    });
    assert.equal(unknown.statusCode, 400);
    const badInstall = await t.app.inject({
      method: "POST",
      url: "/api/app/events",
      payload: { ...client, installId: "idfa", events: [{ name: "app_open", at: new Date().toISOString() }] },
    });
    assert.equal(badInstall.statusCode, 400);
  });

  it("время из будущего не принимается как есть", async () => {
    await t.app.inject({
      method: "POST",
      url: "/api/app/events",
      payload: { ...client, events: [{ name: "share", at: "2099-01-01T00:00:00Z" }] },
    });
    const row = await t.ctx.db.one<{ occurred_at: Date }>("SELECT occurred_at FROM app_events WHERE name = 'share'");
    assert.ok(row!.occurred_at.getTime() <= Date.now());
  });

  it("отчёт о сбое сохраняется и виден в админке целиком", async () => {
    const response = await t.app.inject({
      method: "POST",
      url: "/api/app/diagnostics",
      payload: {
        ...client,
        osVersion: "iOS 18.1",
        device: "iPhone16,2",
        reports: [{ kind: "crash", summary: "EXC_BAD_ACCESS в WatchView", payload: { callStackTree: { frames: [1, 2, 3] } } }],
      },
    });
    assert.equal(response.statusCode, 200);
    const body = await health();
    assert.deepEqual(body.crashesByVersion, [{ appVersion: "1.0 (42)", kind: "crash", count: 1, devices: 1 }]);
    const [report] = body.recentReports;
    assert.equal(report.summary, "EXC_BAD_ACCESS в WatchView");
    assert.equal(report.device, "iPhone16,2");
    const full = await t.app.inject({ method: "GET", url: `/api/admin/app-diagnostics/${report.id}`, headers: auth(admin) });
    assert.deepEqual(full.json().payload, { callStackTree: { frames: [1, 2, 3] } });
    const missing = await t.app.inject({ method: "GET", url: "/api/admin/app-diagnostics/abc", headers: auth(admin) });
    assert.equal(missing.statusCode, 404);
  });

  it("здоровье приложения видит только администратор", async () => {
    const response = await t.app.inject({ method: "GET", url: "/api/admin/app-health", headers: auth(user) });
    assert.equal(response.statusCode, 403);
  });
});

describe("Первый запуск: кого отслеживать", () => {
  let t: TestApp;
  let fan: TestUser;
  let cook: TestUser;
  let gamer: TestUser;
  let popular: TestUser;

  const suggested = async (query: string, user?: TestUser) =>
    (await t.app.inject({ method: "GET", url: `/api/onboarding/channels${query}`, headers: user ? auth(user) : {} })).json().channels as {
      channel: { slug: string };
    }[];

  before(async () => {
    t = await createTestApp();
    fan = await registerUser(t.app, { username: "fan_one" });
    cook = await registerUser(t.app, { username: "cook_one" });
    gamer = await registerUser(t.app, { username: "gamer_one" });
    popular = await registerUser(t.app, { username: "popular_one" });
    for (const [user, categoryId] of [
      [cook, "food"],
      [gamer, "games"],
      [popular, "talk"],
    ] as const) {
      const r = await t.app.inject({ method: "PATCH", url: "/api/studio", headers: auth(user), payload: { title: "", categoryId, tags: [] } });
      assert.equal(r.statusCode, 200, r.body);
    }
    // У «популярного» больше всего подписчиков.
    for (const follower of [cook, gamer]) {
      await t.app.inject({ method: "PUT", url: `/api/channels/${popular.username}/follow`, headers: auth(follower) });
    }
  });
  after(() => t.close());

  it("без категорий — самые популярные первыми", async () => {
    const list = await suggested("");
    assert.equal(list[0]?.channel.slug, "popular_one");
  });

  it("выбранные категории — выше популярных", async () => {
    const list = await suggested("?categories=food,games&limit=2");
    assert.deepEqual(list.map((s) => s.channel.slug).sort(), ["cook_one", "gamer_one"]);
  });

  it("без своего канала и тех, кого уже отслеживает", async () => {
    await t.app.inject({ method: "PUT", url: `/api/channels/${cook.username}/follow`, headers: auth(fan) });
    const slugs = (await suggested("?limit=30", fan)).map((s) => s.channel.slug);
    assert.ok(!slugs.includes("fan_one"));
    assert.ok(!slugs.includes("cook_one"));
    assert.ok(slugs.includes("gamer_one"));
  });
});
