import test from "node:test";
import assert from "node:assert/strict";
import { sql } from "drizzle-orm";
import { db, pool } from "./db";
import { storage } from "./storage";
import { inviteReportQuery } from "./inviteOutcomes";

// Development only. Shadow every storage table and roll back the whole test.
test(
  "confirmed invite outcomes, membership changes and weekly cohorts",
  { skip: process.env.INVITE_DB_TEST !== "1" },
  async (t) => {
    const rollback = new Error("end fixtures");
    try {
      await db.transaction(async (tx) => {
        for (const table of [
          "users",
          "teams",
          "team_members",
          "feed_posts",
          "feed_post_comments",
          "invite_acceptances",
          "invite_posts",
        ]) {
          await tx.execute(
            sql.raw(
              `CREATE TEMP TABLE ${table} (LIKE public.${table} INCLUDING DEFAULTS INCLUDING INDEXES) ON COMMIT DROP`,
            ),
          );
        }
        await tx.execute(
          sql`ALTER TABLE invite_acceptances ADD FOREIGN KEY(membership_id) REFERENCES team_members(id) ON DELETE SET NULL`,
        );
        t.mock.method(db, "transaction", tx.transaction.bind(tx));
        t.mock.method(db, "select", tx.select.bind(tx));
        await tx.execute(
          sql`INSERT INTO users(id,username,email,is_platform_owner) SELECT id,id,id||'@sample.local',id='owner' FROM unnest(array['member','peer','other','owner','late']) id`,
        );
        await tx.execute(
          sql`INSERT INTO teams(id,name,owner_id,invite_code) VALUES ('a','A','peer','valid'),('b','B','other','other')`,
        );
        await tx.execute(
          sql`INSERT INTO team_members(team_id,user_id) VALUES ('a','peer'),('a','owner'),('b','other')`,
        );
        const rows = async () =>
          (await tx.execute(sql`select id,replied_at from invite_acceptances`))
            .rows;
        const report = async () =>
          (await tx.execute(inviteReportQuery(new Date()))).rows;
        assert.equal((await report())[0].status, "unavailable");
        assert.equal(await storage.getTeamByInviteCode("invalid"), undefined);
        const team = await storage.getTeamByInviteCode("valid");
        assert.equal(
          await storage.joinTeamWithCap(team!.id, "member", 2),
          "full",
        );
        assert.equal(await storage.joinTeamWithCap("b", "owner", 10), "joined");
        assert.equal((await rows()).length, 0);
        assert.equal(
          await storage.joinTeamWithCap("a", "member", 10),
          "joined",
        );
        assert.equal(
          await storage.joinTeamWithCap("a", "member", 10),
          "already_member",
        );
        assert.equal((await rows()).length, 1);
        const post = async () =>
          storage.createFeedPost("member", "hello", null, { composer: true });
        const reply = async (id: string, user = "peer") =>
          storage.addFeedPostComment(id, user, "reply");
        const automatic = await storage.createFeedPost("member", "automatic");
        await reply(automatic.id);
        const first = await post();
        for (const user of ["member", "owner", "other"])
          await reply(first.id, user);
        await tx.execute(sql`delete from team_members where user_id='peer'`);
        await reply(first.id);
        assert.equal((await rows())[0].replied_at, null);
        await tx.execute(
          sql`insert into team_members(team_id,user_id) values ('a','peer')`,
        );
        await reply(first.id);
        const stamp = (await rows())[0].replied_at;
        assert.ok(stamp);
        await reply((await post()).id);
        assert.deepEqual((await rows())[0].replied_at, stamp);
        await tx.execute(sql`delete from team_members where user_id='member'`);
        assert.equal(
          await storage.joinTeamWithCap("a", "member", 10),
          "joined",
        );
        await reply(first.id);
        const second = await post();
        const current = (await report())[0];
        assert.deepEqual(
          [current.status, current.accepted, current.replied],
          ["partial", 2, 1],
        );
        await tx.execute(
          sql`update invite_acceptances set accepted_at=statement_timestamp()-interval '168 hours' where replied_at is null`,
        );
        await reply(second.id);
        assert.equal((await report())[1].replied, 0);
        await tx.execute(
          sql`update invite_acceptances set accepted_at=statement_timestamp()-interval '30 days' where replied_at is null`,
        );
        assert.deepEqual(
          (await report()).map((r) => r.status),
          ["partial", "pending", "complete", "complete"],
        );
        throw rollback;
      });
    } catch (err) {
      if (err !== rollback) throw err;
    } finally {
      await pool.end();
    }
  },
);
