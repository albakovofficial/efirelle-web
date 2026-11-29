import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { auth, createTestApp, registerUser, type TestApp, type TestUser } from "./helpers.js";

describe("Продолжить просмотр", () => {
  let t: TestApp;
  let streamer: TestUser;
  let fan: TestUser;
  let sessionId: string;

  const home = async () => (await t.app.inject({ method: "GET", url: "/api/home", headers: auth(fan) })).json();
  const save = (positionSeconds: number, id = sessionId) =>
    t.app.inject({ method: "PUT", url: `/api/recordings/${id}/progress`, headers: auth(fan), payload: { positionSeconds } });

  before(async () => {
    t = await createTestApp();
    streamer = await registerUser(t.app, { username: "vod" });
    fan = await registerUser(t.app);
    await t.app.inject({ method: "PUT", url: "/api/studio/recordings", headers: auth(streamer), payload: { save: true } });
    await t.app.inject({ method: "POST", url: "/api/internal/media/ready?path=live/vod" });
    await t.app.inject({ method: "POST", url: "/api/internal/media/not-ready?path=live/vod" });
    const row = await t.ctx.db.one<{ id: string }>(
      `UPDATE stream_sessions SET started_at = now() - interval '20 minutes', ended_at = now() - interval '10 minutes'
       WHERE channel_id = $1 RETURNING id::text`,
      [streamer.id],
    );
    sessionId = row!.id;
  });
  after(() => t.close());

  it("начатая запись появляется в «Продолжить просмотр» с местом остановки", async () => {
    assert.equal((await save(120)).statusCode, 200);
    const [item] = (await home()).continueWatching;
    assert.equal(item.channel.slug, "vod");
    assert.equal(item.recording.id, sessionId);
    assert.equal(item.recording.progressSeconds, 120);
  });

  it("досмотренная запись из списка уходит", async () => {
    await save(590);
    assert.deepEqual((await home()).continueWatching, []);
  });

  it("несуществующая запись — 404, гостю — нельзя", async () => {
    assert.equal((await save(10, "999999")).statusCode, 404);
    assert.equal((await save(10, "abc")).statusCode, 404);
    const guest = await t.app.inject({ method: "PUT", url: `/api/recordings/${sessionId}/progress`, payload: { positionSeconds: 1 } });
    assert.equal(guest.statusCode, 401);
  });
});
