import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { apiRequest } from "@/lib/queryClient";
import { PulseButton } from "@/components/ui/pulse-button";
import {
  compareDownloads,
  header,
  latestDay,
  type Snapshot,
  type Change,
  type Store,
} from "@shared/storeDownloads";

const path = "/api/admin/store-downloads";
const control = "rounded-md border bg-transparent p-2 min-w-0 max-w-full";
const labels = { apple: "Apple App Store", google: "Google Play" };
type Preview = { changes: Change[]; revision: string };
async function post<T>(data: object): Promise<T> {
  const res = await apiRequest("POST", path, data);
  return res.json();
}
function sample(store: Store) {
  const text = [
    header(store),
    "YYYY-MM-DD,total,,10",
    "YYYY-MM-DD,campaign,Monday Friend,4",
    "YYYY-MM-DD,unattributed,,withheld",
  ].join("\r\n");
  return "data:text/csv;charset=utf-8," + encodeURIComponent(text);
}

function ImportPanel({
  store,
  refresh,
}: {
  store: Store;
  refresh: (day: string) => void;
}) {
  const [file, setFile] = useState<File>();
  const [draft, setDraft] = useState<Preview & { csv: string }>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  async function submit(save: boolean) {
    if (!file || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (file.size > 300000) {
        setError("Choose a CSV under 300 KB.");
        return;
      }
      const csv = draft?.csv ?? (await file.text());
      const result = await post<Preview>({
        store,
        csv,
        action: save ? "import" : "preview",
        revision: draft?.revision,
      });
      const changed = result.changes.filter(
        (c) => c.action !== "unchanged",
      ).length;
      if (!save) {
        setDraft({ ...result, csv });
        if (!changed) setNotice("Already imported. No changes needed.");
      } else {
        setDraft(undefined);
        setNotice(
          `${changed} reporting days saved. Identical days were skipped.`,
        );
        refresh(result.changes[result.changes.length - 1].day);
      }
    } catch (e) {
      setDraft(undefined);
      let message =
        "Could not confirm the request. Check access and preview again before saving.";
      if (e instanceof Error && e.message.startsWith("400: ")) {
        try {
          message = JSON.parse(e.message.slice(5)).message || message;
        } catch {
          /* keep generic error */
        }
      }
      setError(message);
    } finally {
      setBusy(false);
    }
  }
  const changed = draft?.changes.filter((c) => c.action !== "unchanged") ?? [];
  const replacements = changed.filter((c) => c.action === "replace").length;
  return (
    <details className="border-t pt-3 body-sm">
      <summary className="cursor-pointer font-semibold">
        Import {labels[store]} CSV
      </summary>
      <div className="grid gap-3 pt-3">
        <ol className="list-decimal pl-5 space-y-2">
          <li>
            {store === "apple"
              ? "In App Store Connect Analytics, select FayaFlex → First-Time Downloads, daily (UTC)."
              : "In Play Console, select FayaFlex new users / first-time installers by day (Pacific time). Exclude returning users and new devices for existing users."}{" "}
            Use completed reporting days and the same filters for campaigns and
            totals. Exclude identifiable tests and owner activity at source.
          </li>
          <li>
            Copy daily figures into the{" "}
            <a
              className="underline font-semibold"
              download={`${store}-downloads.csv`}
              href={sample(store)}
            >
              CSV template
            </a>
            . Replace all sample rows. Use YYYY-MM-DD and one total per day. Raw
            store exports are not accepted.
          </li>
          <li>
            Add optional campaign rows with unique, case-sensitive labels or an
            unattributed row for an explicit store bucket. Use mutually
            exclusive categories. Leave the name empty except for campaigns.
          </li>
          <li>
            Enter 0 only for reported zero, <b>withheld</b> for suppressed
            values or <b>missing</b> if unavailable. Save as comma-separated
            UTF-8, maximum 2,000 rows, 300 KB. No personal data.
          </li>
        </ol>
        <input
          aria-label={`${labels[store]} CSV`}
          className={control}
          type="file"
          accept=".csv,text/csv"
          disabled={busy}
          onChange={(e) => {
            setFile(e.target.files?.[0]);
            setDraft(undefined);
            setError("");
            setNotice("");
          }}
        />
        <PulseButton
          variant="secondary"
          disabled={!file || busy}
          onClick={() => void submit(false)}
        >
          Preview file
        </PulseButton>
        {busy && <p role="status">Checking store figures…</p>}
        {error && <p role="alert">{error}</p>}
        {notice && <p role="status">{notice}</p>}
        {draft && (
          <>
            <p>
              {changed.length - replacements} new · {replacements} replacements
              · {draft.changes.length - changed.length} unchanged
            </p>
            {replacements > 0 && (
              <p role="alert" className="font-semibold">
                Each replacement overwrites the entire date, removing omitted
                campaigns. Other dates and stores stay unchanged.
              </p>
            )}
            <div className="max-h-72 overflow-auto rounded-md p-3 bg-[var(--surface-sunken)]">
              {draft.changes.map((c) => (
                <div className="border-b py-2 break-words" key={c.day}>
                  <strong>
                    {c.day} · {c.action}
                  </strong>
                  {c.action === "replace" && (
                    <p>Before: {describe(c.previous)}</p>
                  )}
                  <p>File: {describe(c.entries)}</p>
                </div>
              ))}
            </div>
            {!!changed.length && (
              <PulseButton disabled={busy} onClick={() => void submit(true)}>
                {replacements
                  ? "Confirm replacement and import"
                  : "Confirm import"}
              </PulseButton>
            )}
          </>
        )}
      </div>
    </details>
  );
}
function describe(entries: Snapshot["entries"]) {
  return entries
    .map((e) => `${e.campaign || "Store total"}: ${e.value}`)
    .join(" · ");
}

export default function StoreDownloads({ owner }: { owner: string }) {
  const [store, setStore] = useState<Store>("apple");
  const [end, setEnd] = useState(latestDay("google"));
  const [days, setDays] = useState(7);
  const max = latestDay(store);
  const valid = !!end && end <= max && end >= "2000-01-01";
  const query = useQuery({
    queryKey: [path, owner, store, end, days],
    enabled: valid,
    retry: false,
    gcTime: 0,
    staleTime: 0,
    queryFn: async () => {
      const { rows } = await post<{ rows: Snapshot[] }>({
        action: "report",
        store,
        end,
        days,
      });
      return compareDownloads(rows, end, days);
    },
  });
  const report =
    valid && query.isSuccess && !query.isFetching ? query.data : undefined;
  return (
    <section
      id="downloads"
      className="grid min-w-0 gap-4 rounded-xl bg-[var(--surface)] p-5 shadow-sm"
    >
      <h2 className="heading-lg">First-time store downloads</h2>
      <p className="body-sm">
        Store-reported acquisitions only, not pageviews or registrations.
        Anonymous totals can include owners or tests the store cannot separate.
      </p>
      <div className="flex flex-wrap gap-3 body-sm">
        <label className="grid gap-1">
          Store
          <select
            className={control}
            value={store}
            onChange={(e) => {
              const next = e.target.value as Store;
              setStore(next);
              if (end > latestDay(next)) setEnd(latestDay(next));
            }}
          >
            <option value="apple">Apple App Store</option>
            <option value="google">Google Play</option>
          </select>
        </label>
        <label className="grid gap-1">
          Through ({store === "apple" ? "UTC" : "Pacific"})
          <input
            className={control}
            type="date"
            min="2000-01-01"
            max={max}
            value={end}
            onChange={(e) => setEnd(e.target.value)}
          />
        </label>
        <label className="grid gap-1">
          Compare
          <select
            className={control}
            value={days}
            onChange={(e) => setDays(Number(e.target.value))}
          >
            {[1, 7, 28].map((n) => (
              <option key={n} value={n}>
                {n} {n === 1 ? "day" : "days"}
              </option>
            ))}
          </select>
        </label>
      </div>
      {!valid ? (
        <p role="alert">Choose a completed store date.</p>
      ) : query.isError ? (
        <p role="alert">
          Downloads unavailable.{" "}
          <button className="underline" onClick={() => void query.refetch()}>
            Retry
          </button>
        </p>
      ) : !report ? (
        <p role="status">Loading downloads…</p>
      ) : (
        <>
          <div className="body-sm">
            {report.periods.map((p, i) => (
              <p key={p.from}>
                {i ? "Current" : "Previous"}: {p.from} – {p.to}
              </p>
            ))}
          </div>
          <div className="overflow-auto max-h-96">
            <table className="w-full text-left body-sm">
              <thead>
                <tr>
                  {["Breakdown", "Previous", "Current", "Change"].map((h) => (
                    <th className="p-2" key={h}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {report.result.map((r) => (
                  <tr key={r.campaign} className="border-t">
                    <th scope="row" className="p-2 break-words max-w-52">
                      {r.campaign || "Store total"}
                    </th>
                    {r.readings.map((a, i) => (
                      <td key={i} className="p-2">
                        {a.value ??
                          `Unavailable · ${[a.missing && `${a.missing} missing`, a.withheld && `${a.withheld} withheld`].filter(Boolean).join(", ")}`}
                      </td>
                    ))}
                    <td className="p-2">
                      {r.delta === null
                        ? "—"
                        : r.delta > 0
                          ? `+${r.delta}`
                          : r.delta}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="body-sm text-[var(--ink-muted)]">
            Incomplete periods have no total or change for that row. Campaigns
            may cover only part of the store total and are never added to it.
          </p>
        </>
      )}
      <ImportPanel
        key={store}
        store={store}
        refresh={(day) => {
          setEnd(day);
          if (day === end) void query.refetch();
        }}
      />
    </section>
  );
}
