import { and, between, eq, inArray, sql } from "drizzle-orm";
import { storeDownloadDays as downloads } from "../shared/schema";
import { downloadHandler, ImportError, preview } from "./storeDownloads";
import type { db as database } from "./db";

export function storeDownloadRoute(
  db: typeof database,
  isOwner: (id: string) => Promise<boolean>,
) {
  return downloadHandler(
    isOwner,
    (store, start, end) =>
      db
        .select()
        .from(downloads)
        .where(
          and(eq(downloads.store, store), between(downloads.day, start, end)),
        )
        .orderBy(downloads.day),
    (rows, revision) =>
      db.transaction(async (tx) => {
        const store = rows[0].store;
        if (revision)
          await tx.execute(
            sql`select pg_advisory_xact_lock(hashtext(${"downloads:" + store}))`,
          );
        const saved = await tx
          .select()
          .from(downloads)
          .where(
            and(
              eq(downloads.store, store),
              inArray(
                downloads.day,
                rows.map((r) => r.day),
              ),
            ),
          );
        const result = preview(rows, saved);
        if (!revision) return result;
        const changes = result.changes.filter((c) => c.action !== "unchanged");
        if (!changes.length) return result;
        if (revision !== result.revision)
          throw new ImportError(
            "The saved data changed. Preview the file again.",
          );
        await tx
          .insert(downloads)
          .values(
            changes.map(({ store, day, entries }) => ({ store, day, entries })),
          )
          .onConflictDoUpdate({
            target: [downloads.store, downloads.day],
            set: { entries: sql`excluded.entries` },
          });
        return result;
      }),
  );
}
