import test from "node:test";
import assert from "node:assert/strict";
import { cadenceBlocked, engagementWindow } from "./pushCadence";
import { pushDestination } from "../client/src/lib/pushDestination";
import { notificationPrefsSchema } from "../shared/schema";
import { deadlineMinutes, closeRankGap } from "./engagementRules";
test("deadline alerts expire and do not claim exact two hours", () => {
  assert.equal(deadlineMinutes(126*60000),null);
  assert.equal(deadlineMinutes(125*60000),125);
  assert.equal(deadlineMinutes(119*60000),119);
  assert.equal(deadlineMinutes(0),null);
  assert.equal(deadlineMinutes(-1),null);
});
test("close rank uses true gap and skips ties, winners, distant and inactive members", () => {
  const rows=[{calories:1200,rank:1},{calories:1200,rank:1},{calories:1000,rank:3},{calories:799,rank:4},{calories:0,rank:5}];
  assert.equal(closeRankGap(rows,0),null);
  assert.equal(closeRankGap(rows,1),null);
  assert.deepEqual(closeRankGap(rows,2),{gap:200,rank:1});
  assert.equal(closeRankGap(rows,3),null);
  assert.equal(closeRankGap(rows,4),null);
});
test("SAST quiet hours include midnight and stop at 22:00", () => {
  for (const [time,allowed] of [["05:59",false],["06:00",true],["19:59",true],["20:00",false],["23:30",false]] as const) {
    assert.equal(engagementWindow(new Date(`2026-10-26T${time}:00Z`)).allowed,allowed);
  }
  assert.equal(engagementWindow(new Date("2026-10-26T23:30:00Z")).day,"2026-10-27");
});
test("daily cap, cooldown and durable duplicates independently suppress", () => {
  assert.equal(cadenceBlocked({today:0,recent:null,duplicate:null}),false);
  for (const row of [{today:3,recent:false,duplicate:false},{today:1,recent:true,duplicate:false},{today:0,recent:false,duplicate:true}]) assert.equal(cadenceBlocked(row),true);
});
test("destinations preserve specific screens without accepting external links", () => {
  for (const path of ["/teams/abc","/global-challenges/xyz","/leaderboard","/track?tab=devices","/messages/abc"]) {
    assert.equal(pushDestination(path),path);
  }
  assert.equal(pushDestination("/teams/abc?fromPush=1"),"/teams/abc");
  for(const path of ["https://evil.test","//evil.test","/\\evil.test","/api/delete","/auth",null]) assert.equal(pushDestination(path),null);
});
test("new notification preferences have defaults and allow independent opt-out", () => {
  assert.equal(notificationPrefsSchema.parse({}).teammateActivity,true);
  const prefs=notificationPrefsSchema.parse({teammateActivity:false,closeRank:false,challengeDeadline:false});
  assert.equal(prefs.closeRank,false); assert.equal(prefs.challengeDeadline,false);
});
