import { test } from "node:test";
import assert from "node:assert/strict";
import { feedAttribution, officialAnnouncementAuthor } from "./feedAttribution";
import { TIMELINE_ANNOUNCEMENT, OCTOBER_WINNERS_ANNOUNCEMENT } from "../shared/timelineAnnouncement";

test("official announcement does not expose approver profile; only its approver can delete", () => {
  const post = { id: TIMELINE_ANNOUNCEMENT.postId, userId: "owner" };
  const personal = { id: "owner", username: "private-name", team: { id: "private-team" }, email: "private" };
  const member = feedAttribution(post, personal, "member");
  assert.deepEqual(member.user, officialAnnouncementAuthor);
  assert.equal(member.userId, "fayaflex-official");
  assert.equal(member.canDelete, false);
  assert.equal(member.isOfficial, true);
  assert.equal(JSON.stringify(member).includes("private"), false);
  assert.equal(feedAttribution(post, personal, "owner").canDelete, true);
});

test("personal posts retain their real author and remain non-official", () => {
  const author = { id: "owner", username: "member-name" };
  const result = feedAttribution({ id: "ordinary-post", userId: "owner" }, author, "owner");
  assert.deepEqual(result, { userId: "owner", user: author, canDelete: true, isOfficial: false });
});

test("winners announcement is attributed to FayaFlex, not the approving owner", () => {
  const result = feedAttribution({ id: OCTOBER_WINNERS_ANNOUNCEMENT.postId, userId: "owner" }, { username: "personal" }, "member");
  assert.deepEqual(result.user, officialAnnouncementAuthor);
  assert.equal(result.isOfficial, true);
  assert.equal(result.canDelete, false);
});