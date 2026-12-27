import { createHash } from "node:crypto";
import { z } from "zod";
import type { Request, Response } from "express";
import {
  header,
  latestDay,
  shift,
  type Snapshot,
  type Change,
  type Store,
} from "../shared/storeDownloads";

export class ImportError extends Error {}
export function validDay(day: string, store: Store) {
  return (
    /^20\d{2}-\d\d-\d\d$/.test(day) &&
    Number.isFinite(Date.parse(day)) &&
    shift(day, 0) === day &&
    day <= latestDay(store)
  );
}
// Restricted UTF-8 CSV: one physical line per record, with standard escaped quotes.
function fields(line: string, n: number) {
  const re = new RegExp('(?:"((?:[^"]|"")*)"|([^,"]*)),', "y");
  const cells: string[] = [];
  while (re.lastIndex < line.length + 1) {
    const match = re.exec(line + ",");
    if (!match || cells.length === 4)
      throw new ImportError(`Line ${n}: expected four CSV fields.`);
    cells.push((match[1]?.replace(/""/g, '"') ?? match[2]).trim());
  }
  if (cells.length !== 4)
    throw new ImportError(`Line ${n}: expected four CSV fields.`);
  return cells;
}
const campaignLabel = new RegExp(
  String.raw`^[\p{L}\p{N}][\p{L}\p{N} _.,:+&()/-]{0,79}$`,
  "u",
);
export function parseDownloads(store: Store, csv: string): Snapshot[] {
  const lines = csv
    .replace(/^\uFEFF/, "")
    .trimEnd()
    .split(/\r?\n/);
  if (
    lines.length < 2 ||
    lines.length > 2001 ||
    fields(lines[0], 1).join(",") !== header(store)
  )
    throw new ImportError(
      `Use the ${store} template with 1–2,000 data rows. Expected ${header(store)}.`,
    );
  const groups = new Map<string, Snapshot>();
  for (let i = 1; i < lines.length; i++) {
    const [day, scope, name, raw] = fields(lines[i], i + 1);
    const fail = (reason: string) =>
      new ImportError(`Line ${i + 1}: ${reason}`);
    if (!validDay(day, store))
      throw fail("Use a completed reporting date (YYYY-MM-DD).");
    if (
      !["total", "unattributed", "campaign"].includes(scope) ||
      (scope === "campaign" ? !name : !!name)
    )
      throw fail(
        "Only campaign rows need a name. Use total or unattributed with an empty name.",
      );
    if (
      name &&
      (!campaignLabel.test(name) ||
        /^(unattributed|total|store total)$/i.test(name))
    )
      throw fail(
        "Use a distinct campaign label starting with a letter or digit (80 characters max).",
      );
    if (!/^(0|[1-9]\d{0,8}|withheld|missing)$/.test(raw))
      throw fail("Enter a whole number (0–999999999), withheld or missing.");
    const campaign = scope === "unattributed" ? "Unattributed" : name;
    const row = groups.get(day) ?? {
      day,
      store,
      entries: [] as Snapshot["entries"],
    };
    if (row.entries.some((e) => e.campaign === campaign))
      throw fail("Duplicate date and category. Include each only once.");
    row.entries.push({
      campaign,
      value: raw === "withheld" || raw === "missing" ? raw : Number(raw),
    });
    groups.set(day, row);
  }
  for (const { day, entries } of Array.from(groups.values())) {
    entries.sort((a, b) => (a.campaign < b.campaign ? -1 : 1));
    if (entries[0].campaign !== "")
      throw new ImportError(
        `${day}: add a total row (use missing if unavailable).`,
      );
    const total = entries[0].value;
    const known = entries
      .slice(1)
      .reduce((sum, e) => sum + (typeof e.value === "number" ? e.value : 0), 0);
    if (typeof total === "number" && known > total)
      throw new ImportError(
        `${day}: breakdown exceeds the store total. Check for overlapping campaigns.`,
      );
  }
  return Array.from(groups.values()).sort((a, b) => a.day.localeCompare(b.day));
}
export function preview(rows: Snapshot[], saved: Snapshot[]) {
  const changes: Change[] = rows.map((row) => {
    const previous =
      saved.find((s) => s.day === row.day && s.store === row.store)?.entries ??
      [];
    const same =
      previous.length === row.entries.length &&
      previous.every(
        (e, i) =>
          e.campaign === row.entries[i].campaign &&
          e.value === row.entries[i].value,
      );
    return {
      ...row,
      previous: previous.map(({ campaign, value }) => ({ campaign, value })),
      action: same ? "unchanged" : previous.length ? "replace" : "new",
    };
  });
  return {
    changes,
    revision: createHash("sha256")
      .update(JSON.stringify(changes))
      .digest("hex"),
  };
}
const store = z.enum(["apple", "google"]);
const request = z.discriminatedUnion("action", [
  z.object({
    store,
    action: z.literal("report"),
    end: z.string(),
    days: z.union([z.literal(1), z.literal(7), z.literal(28)]),
  }),
  z.object({
    store,
    action: z.literal("preview"),
    csv: z.string().max(300000),
  }),
  z.object({
    store,
    action: z.literal("import"),
    csv: z.string().max(300000),
    revision: z.string().length(64),
  }),
]);
export function downloadHandler(
  owner: (id: string) => Promise<boolean>,
  report: (store: Store, start: string, end: string) => Promise<Snapshot[]>,
  processRows: (
    rows: Snapshot[],
    revision?: string,
  ) => Promise<ReturnType<typeof preview>>,
) {
  return async (req: Request, res: Response) => {
    res.setHeader("Cache-Control", "no-store");
    if (!req.user?.id) return res.sendStatus(401);
    try {
      if (!(await owner(req.user.id))) return res.sendStatus(403);
      const input = request.safeParse(req.body);
      if (!input.success || !req.is("application/json"))
        throw new ImportError("Check your reporting dates and file size.");
      const data = input.data;
      if (data.action === "report") {
        if (!validDay(data.end, data.store))
          throw new ImportError("Choose a completed reporting day.");
        return res.json({
          rows: await report(
            data.store,
            shift(data.end, 1 - 2 * data.days),
            data.end,
          ),
        });
      }
      return res.json(
        await processRows(
          parseDownloads(data.store, data.csv),
          data.action === "import" ? data.revision : undefined,
        ),
      );
    } catch (e) {
      if (e instanceof ImportError)
        return res.status(400).json({ message: e.message });
      return res.status(503).json({
        message: "Store report unavailable. Refresh before retrying.",
      });
    }
  };
}
