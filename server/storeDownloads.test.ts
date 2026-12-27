import { test } from "node:test";
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import pg from "pg";
import { drizzle } from "drizzle-orm/node-postgres";
import { compareDownloads, latestDay, header } from "../shared/storeDownloads";
import { parseDownloads } from "./storeDownloads";
import { storeDownloadRoute } from "./storeDownloadRoute";

const file =
  header("apple") +
  '\n2026-01-01,total,,6\n2026-01-01,campaign,"Walk, run",3\n2026-01-01,unattributed,,withheld\n2026-01-02,total,,0';
test("reject mixed metrics, partial dates, bad counts, duplicate or overlapping breakdowns", () => {
  for (const bad of [
    file.replace("downloads", "installers"),
    file.replace("01-01", "02-30"),
    file.replace(",6", ",-1"),
    file.replace(",6", ",1.5"),
    file.replace(",6", ","),
    file.replace(",6", ",2"),
    file + "\n2026-01-01,total,,6",
    file.replace("2026", "2099"),
    file.replace('"Walk, run"', "bad@example.com"),
    file.replace('"Walk, run"', '"broken'),
    file.replace("total,,6", "campaign,Run,6"),
  ])
    assert.throws(() => parseDownloads("apple", bad));
});
test("equal windows, withheld vs missing, no invented zero or double counting", () => {
  const rows = parseDownloads(
    "apple",
    "\uFEFF" + file.replaceAll("\n", "\r\n"),
  );
  const { result, periods } = compareDownloads(rows, "2026-01-02", 1);
  assert.equal(periods[0].to, "2026-01-01");
  assert.equal(result[0].delta, -6);
  assert.equal(result[0].readings[1].value, 0);
  assert.equal(result.find((r) => r.campaign === "Walk, run")!.delta, null);
  const unattributed = result.find((r) => r.campaign === "Unattributed")!;
  assert.equal(unattributed.readings[0].withheld, 1);
  assert.equal(unattributed.readings[1].missing, 1);
  const week = compareDownloads(rows, "2026-01-02", 7);
  assert.equal(week.periods[0].from, "2025-12-20");
  assert.equal(week.result[0].readings[1].missing, 5);
  assert.equal(week.result[0].readings[1].value, null);
  const at = new Date("2026-02-01T02:30Z");
  assert.equal(latestDay("google", at), "2026-01-30");
  assert.equal(latestDay("apple", at), "2026-01-31");
});
// Use a fresh private Unix socket only, never the project database.
test("owner-only atomic imports, stale previews, corrections and separate stores", async (t) => {
  if (
    !["initdb", "pg_ctl"].every((bin) => {
      try {
        execFileSync(bin, ["--version"]);
        return true;
      } catch {
        return false;
      }
    })
  ) {
    t.skip("PostgreSQL tools required");
    return;
  }
  const dir = mkdtempSync(tmpdir() + "/ff-store-");
  const data = dir + "/pg";
  execFileSync("initdb", [
    "-D",
    data,
    "-A",
    "trust",
    "-U",
    "fixture",
    "--no-locale",
    "-E",
    "UTF8",
  ]);
  execFileSync("pg_ctl", [
    "-D",
    data,
    "-l",
    dir + "/log",
    "-o",
    `-k ${dir} -h '' -p 55229`,
    "-w",
    "start",
  ]);
  const pool = new pg.Pool({
    host: dir,
    port: 55229,
    database: "postgres",
    user: "fixture",
    ssl: false,
  });
  t.after(async () => {
    await pool.end();
    execFileSync("pg_ctl", ["-D", data, "-m", "fast", "stop"]);
    rmSync(dir, { recursive: true, force: true });
  });
  await pool.query(
    "create table store_download_days(store text not null,day date not null,entries jsonb not null,unique(store,day))",
  );
  const handle = storeDownloadRoute(
    drizzle(pool) as any,
    async (id) => id === "owner",
  );
  async function call(body: object, id = "owner", expected = 200) {
    let status = 200,
      result: any;
    await handle(
      {
        user: id ? { id } : undefined,
        is: () => true,
        body: { store: "apple", ...body },
      } as any,
      {
        setHeader() {},
        sendStatus(n: number) {
          status = n;
        },
        status(n: number) {
          status = n;
          return this;
        },
        json(data: any) {
          result = data;
        },
      } as any,
    );
    assert.equal(status, expected, JSON.stringify(result));
    return result;
  }
  const report = { action: "report", end: "2026-01-02", days: 1 };
  const preview = { action: "preview", csv: file };
  const save = { action: "import", csv: file, revision: "a".repeat(64) };
  for (const body of [preview, report, save]) {
    await call(body, "", 401);
    await call(body, "other", 403);
  }
  await call({ ...preview, csv: file + ",oops" }, "owner", 400);
  const draft = await call(preview);
  assert.equal((await call(report)).rows.length, 0);
  save.revision = draft.revision;
  const repeated = await Promise.all([call(save), call(save)]);
  assert.deepEqual(repeated.map((x) => x.changes[0].action).sort(), [
    "new",
    "unchanged",
  ]);
  const change = {
    action: "preview",
    csv: header("apple") + "\n2026-01-01,total,,2",
  };
  const correction = await call(change);
  assert.equal(correction.changes[0].previous.length, 3);
  await call({ ...change, action: "import", revision: correction.revision });
  await call(save, "owner", 400);
  const after = await call(report);
  assert.equal(after.rows.length, 2);
  assert.deepEqual(after.rows[0].entries, [{ campaign: "", value: 2 }]);
  const play = {
    ...preview,
    store: "google",
    csv: file.replace("downloads", "installers"),
  };
  await call({
    ...play,
    action: "import",
    revision: (await call(play)).revision,
  });
  assert.equal(
    (await call({ ...report, store: "google" })).rows[0].entries[0].value,
    6,
  );
  assert.deepEqual(await call(report), after);
});
