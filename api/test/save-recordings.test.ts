import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { auth, createTestApp, registerUser, type TestApp, type TestUser } from "./helpers.js";

describe("Сохранять эфиры", () => {
  let t: TestApp;
  let author: TestUser;
  let fan: TestUser;

  const toggle = (save: boolean) =>
    t.app.inject({ method: "PUT", url: "/api/studio/recordings", headers: auth(author), payload: { save } });
  /** Эфир на 10 минут, закончившийся только что. */
  const stream = async () => {
    await t.app.inject({ method: "POST", url: "/api/internal/media/ready?path=live/saver" });
    await t.ctx.db.pool.query(
      "UPDATE stream_sessions SET started_at = now() - interval '10 minutes' WHERE channel_id = $1 AND ended_at IS NULL",
      [author.id],
    );
    await t.app.inject({ method: "POST", url: "/api/studio/end", headers: auth(author), payload: { force: true } });
  };
  const recordings = async () =>
    (await t.app.inject({ method: "GET", url: "/api/channels/saver/watch", headers: auth(fan) })).json().recordings as { id: string }[];

  before(async () => {
    t = await createTestApp();
    author = await registerUser(t.app, { username: "saver" });
    fan = await registerUser(t.app);
  });
  after(() => t.close());

  it("по умолчанию выключено: эфир закончился — записи нет", async () => {
    const studio = (await t.app.inject({ method: "GET", url: "/api/studio", headers: auth(author) })).json();
    assert.equal(studio.saveRecordings, false);
    await stream();
    assert.deepEqual(await recordings(), []);
  });

  it("включили и провели эфир — запись есть", async () => {
    assert.equal((await toggle(true)).statusCode, 200);
    await stream();
    assert.equal((await recordings()).length, 1);
  });

  it("удалить запись может только автор канала", async () => {
    const [recording] = await recordings();
    const stranger = await t.app.inject({ method: "DELETE", url: `/api/recordings/${recording!.id}`, headers: auth(fan) });
    assert.equal(stranger.statusCode, 403);
    const own = await t.app.inject({ method: "DELETE", url: `/api/recordings/${recording!.id}`, headers: auth(author) });
    assert.equal(own.statusCode, 200);
    assert.deepEqual(await recordings(), []);
    const progress = await t.app.inject({
      method: "PUT",
      url: `/api/recordings/${recording!.id}/progress`,
      headers: auth(fan),
      payload: { positionSeconds: 10 },
    });
    assert.equal(progress.statusCode, 404);
  });
});
