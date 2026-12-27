import test from "node:test";
import assert from "node:assert/strict";
import { announcementCaption, timelineAnnouncementHandler, type AnnouncementStore } from "./timelineAnnouncement";
import { MONDAY_FRIEND, TIMELINE_ANNOUNCEMENT, OCTOBER_WINNERS_ANNOUNCEMENT, octoberWinnersCaption } from "../shared/timelineAnnouncement";

function fixture(owner = true, config = { ...TIMELINE_ANNOUNCEMENT, caption: announcementCaption } as { postId: string; imagePath: string; confirmation: string; caption: string }) {
  let stored: { id: string; createdAt: Date } | undefined;
  let writes = 0;
  const store: AnnouncementStore = {
    async getUser(id) { return { id, isPlatformOwner: owner }; },
    async getPost() { return stored; },
    async insertOnce(userId, content, imageUrl) {
      assert.equal(userId, "announcement-owner");
      assert.equal(content, config.caption);
      assert.equal(imageUrl, `https://faya.example${config.imagePath}`);
      if (!stored) { writes++; stored = { id: config.postId, createdAt: new Date() }; }
      return stored;
    },
  };
  const req = {
    user: { id: "announcement-owner" }, protocol: "https",
    get: (name: string) => name === "Host" ? "faya.example" : name === "Origin" ? "https://faya.example" : undefined,
    is: (value: string) => value === "application/json",
    body: { confirmation: config.confirmation },
  };
  const run = async (publish = false, overrides: object = {}) => {
    const res = {
      statusCode: 200, body: {} as any,
      set() { return this; },
      status(code: number) { this.statusCode = code; return this; },
      json(value: unknown) { this.body = value; return this; },
    };
    await timelineAnnouncementHandler(store, publish, config)({ ...req, ...overrides } as any, res as any, error => { throw error; });
    return res;
  };
  return { run, writes: () => writes };
}

test("preview returns exact caption and banner without writing", async () => {
  const f = fixture();
  const r = await f.run();
  assert.equal(r.body.caption, announcementCaption);
  assert.equal(r.body.imageUrl, TIMELINE_ANNOUNCEMENT.imagePath);
  assert.equal(r.body.posted, false);
  assert.equal(f.writes(), 0);
});
test("winners announcement uses approved asset and caption, its own confirmation, and persists once", async () => {
  const config = { ...OCTOBER_WINNERS_ANNOUNCEMENT, caption: octoberWinnersCaption };
  const f = fixture(true, config);
  const preview = await f.run();
  assert.equal(preview.body.imageUrl, "/october-2026-winners.jpg");
  assert.equal(preview.body.caption, octoberWinnersCaption);
  assert.doesNotMatch(preview.body.caption, /disqualified|undercount|2 or more/i);
  assert.equal(f.writes(), 0);
  assert.equal((await f.run(true, { body: { confirmation: TIMELINE_ANNOUNCEMENT.confirmation } })).statusCode, 400);
  const responses = await Promise.all([f.run(true), f.run(true)]);
  responses.forEach(r => assert.equal(r.body.postId, config.postId));
  assert.equal(f.writes(), 1);
  const member = fixture(false, config);
  assert.equal((await member.run(true)).statusCode, 403);
  assert.equal(member.writes(), 0);
});
test("confirmed post persists once; refresh, concurrent confirmation and retries do not duplicate", async () => {
  const f = fixture();
  const responses = await Promise.all([f.run(true), f.run(true), f.run(true)]);
  responses.forEach(r => assert.equal(r.body.posted, true));
  assert.equal(f.writes(), 1);
  await f.run(true);
  assert.equal((await f.run()).body.posted, true);
  assert.equal(f.writes(), 1);
});
test("members cannot preview or post, and missing accounts cannot post", async () => {
  const f = fixture(false);
  assert.equal((await f.run()).statusCode, 403);
  assert.equal((await f.run(true)).statusCode, 403);
  assert.equal((await f.run(true, { user: undefined })).statusCode, 401);
  assert.equal(f.writes(), 0);
});
test("confirmation, JSON and same-origin website are mandatory", async () => {
  const f = fixture();
  assert.equal((await f.run(true, { body: {} })).statusCode, 400);
  assert.equal((await f.run(true, { is: () => false })).statusCode, 415);
  for (const origin of [undefined, "https://evil.example", "https://faya.example.evil.test", "http://localhost"]) {
    const r = await f.run(true, { get: (name: string) => name === "Host" ? "faya.example" : origin });
    assert.equal(r.statusCode, 403);
  }
  assert.equal(f.writes(), 0);
});
test('Monday Friend previews without posting and publishes just once as FayaFlex', async () => {
  const f = fixture(true, MONDAY_FRIEND);
  const preview = await f.run();
  assert.equal(preview.body.caption, 'Who is the friend who gets you moving when you would rather stay in bed?\nTag your Monday friend.\n#FayaFlex #MondayFriend');
  assert.equal(preview.body.imageUrl, '/monday-friend.jpg');
  assert.equal(f.writes(), 0);
  assert.equal((await fixture(false, MONDAY_FRIEND).run(true)).statusCode, 403);
  await f.run(true);
  const {body} = await f.run(true);
  assert.equal(f.writes(), 1);
  const {feedAttribution} = await import('./feedAttribution');
  assert.equal(feedAttribution({id:body.postId,userId:'owner'}, {}, 'member').isOfficial,true);
});
