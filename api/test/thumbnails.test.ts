import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { createTestApp, registerUser, type TestApp } from "./helpers.js";

describe("Настоящие превью эфиров", () => {
  let t: TestApp;
  const captured: string[] = [];

  const stream = async (slug: string) => {
    const body = (await t.app.inject({ method: "GET", url: "/api/streams/live" })).json() as {
      streams: { channel: { slug: string }; thumbnailUrl: string | null }[];
    };
    return body.streams.find((s) => s.channel.slug === slug);
  };
  const goLive = async (slug: string, minutesAgo: number) => {
    await t.app.inject({ method: "POST", url: `/api/internal/media/ready?path=live/${slug}` });
    await t.ctx.db.pool.query(
      `UPDATE channels SET live_since = now() - make_interval(mins => $2)
       WHERE user_id = (SELECT id FROM users WHERE username = $1)`,
      [slug, minutesAgo],
    );
  };

  before(async () => {
    t = await createTestApp({
      captureFrame: async (username, file) => {
        captured.push(username);
        if (username === "broken_cam") return false;
        await writeFile(file, Buffer.from([0xff, 0xd8, 0xff, 0xe0]));
        return true;
      },
    });
    await registerUser(t.app, { username: "cam_live" });
    await registerUser(t.app, { username: "cam_fresh" });
    await registerUser(t.app, { username: "broken_cam" });
  });
  after(() => t.close());

  it("пока кадра нет — превью нет, показываем обложку", async () => {
    await goLive("cam_live", 2);
    assert.equal((await stream("cam_live"))?.thumbnailUrl, null);
  });

  it("кадр снимается и отдаётся с меткой времени против кэша", async () => {
    await t.services.thumbnails.refresh();
    const url = (await stream("cam_live"))?.thumbnailUrl;
    assert.match(url ?? "", /^https:\/\/efirelle\.test\/media\/thumbs\/cam_live\.jpg\?v=\d+$/);
    assert.ok(existsSync(join(t.ctx.config.uploadDir, "thumbs", "cam_live.jpg")));
    assert.ok(!existsSync(join(t.ctx.config.uploadDir, "thumbs", "cam_live.tmp.jpg")));
  });

  it("свежий кадр не переснимается раньше минуты", async () => {
    captured.length = 0;
    await t.services.thumbnails.refresh();
    assert.ok(!captured.includes("cam_live"));
  });

  it("только что начавшийся эфир ждёт несколько секунд, пока пойдёт видео", async () => {
    await t.app.inject({ method: "POST", url: "/api/internal/media/ready?path=live/cam_fresh" });
    captured.length = 0;
    await t.services.thumbnails.refresh();
    assert.ok(!captured.includes("cam_fresh"));
  });

  it("кадр не получился — превью нет", async () => {
    await goLive("broken_cam", 2);
    await t.services.thumbnails.refresh();
    assert.ok(captured.includes("broken_cam"));
    assert.equal((await stream("broken_cam"))?.thumbnailUrl, null);
  });

  it("эфир закончился — превью забывается", async () => {
    await t.ctx.db.pool.query(
      "UPDATE channels SET live_since = NULL, current_session_id = NULL WHERE user_id = (SELECT id FROM users WHERE username = 'cam_live')",
    );
    await t.services.thumbnails.refresh();
    assert.equal(t.services.thumbnails.url("cam_live"), null);
  });
});
