import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { auth, createTestApp, registerUser, type TestApp, type TestUser } from "./helpers.js";

describe("Закреплённое сообщение чата", () => {
  let t: TestApp;
  let owner: TestUser;
  let moderator: TestUser;
  let fan: TestUser;

  before(async () => {
    t = await createTestApp();
    owner = await registerUser(t.app, { username: "nika", displayName: "Ника" });
    moderator = await registerUser(t.app, { email: "admin@efirelle.test", username: "guard", displayName: "Страж" });
    fan = await registerUser(t.app);
  });
  after(() => t.close());

  async function say(user: TestUser, text: string): Promise<string> {
    const response = await t.app.inject({ method: "POST", url: "/api/channels/nika/chat", headers: auth(user), payload: { text } });
    return response.json().message.id as string;
  }

  async function watchPin() {
    return (await t.app.inject({ method: "GET", url: "/api/channels/nika/watch" })).json().pinned;
  }

  it("закрепляют только автор эфира и модератор", async () => {
    const id = await say(fan, "Играем в 22:00?");
    const denied = await t.app.inject({ method: "PUT", url: `/api/chat/messages/${id}/pin`, headers: auth(fan), payload: { minutes: null } });
    assert.equal(denied.statusCode, 403);

    const pinned = await t.app.inject({ method: "PUT", url: `/api/chat/messages/${id}/pin`, headers: auth(owner), payload: { minutes: 30 } });
    assert.equal(pinned.statusCode, 200);
    const pin = pinned.json().pin;
    assert.equal(pin.message.id, id);
    assert.deepEqual(pin.pinnedBy, { name: "Ника", slug: "nika", role: "broadcaster" });
    assert.ok(pin.until);

    const byModerator = await t.app.inject({ method: "PUT", url: `/api/chat/messages/${id}/pin`, headers: auth(moderator), payload: { minutes: null } });
    assert.equal(byModerator.json().pin.pinnedBy.role, "moderator");
    assert.equal(byModerator.json().pin.until, null);
    assert.equal((await watchPin()).message.text, "Играем в 22:00?");
  });

  it("срок закрепа — только из предложенных", async () => {
    const id = await say(fan, "ещё");
    const odd = await t.app.inject({ method: "PUT", url: `/api/chat/messages/${id}/pin`, headers: auth(owner), payload: { minutes: 7 } });
    assert.equal(odd.statusCode, 400);
  });

  it("открепить может автор, а удалённое сообщение открепляется само", async () => {
    const denied = await t.app.inject({ method: "DELETE", url: "/api/channels/nika/chat/pin", headers: auth(fan) });
    assert.equal(denied.statusCode, 403);
    const unpinned = await t.app.inject({ method: "DELETE", url: "/api/channels/nika/chat/pin", headers: auth(owner) });
    assert.equal(unpinned.statusCode, 200);
    assert.equal(await watchPin(), null);

    const id = await say(fan, "важное");
    await t.app.inject({ method: "PUT", url: `/api/chat/messages/${id}/pin`, headers: auth(owner), payload: { minutes: 5 } });
    await t.app.inject({ method: "DELETE", url: `/api/chat/messages/${id}`, headers: auth(owner) });
    assert.equal(await watchPin(), null);
  });
});
