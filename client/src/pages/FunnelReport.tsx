import InviteOutcomes from "@/components/InviteOutcomes";
import StoreDownloads from "@/components/StoreDownloads";
import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import type { CSSProperties } from "react";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest } from "@/lib/queryClient";
import { funnelIds, funnelReportSchema, type FunnelReport as Report } from "@shared/funnelReport";
import { PulseButton } from "@/components/ui/pulse-button";
import { Skeleton } from "@/components/ui/skeleton";

type Metric = Report["metrics"][number];
type Reading = Metric["current"];
type Failure = "unauthorized" | "forbidden" | "service" | "malformed" | "network";

const stack: CSSProperties = { display: "flex", flexDirection: "column", gap: "var(--space-4)" };
const panel: CSSProperties = {
  ...stack,
  padding: "var(--space-5)",
  background: "var(--surface)",
  borderRadius: "var(--radius-md)",
  boxShadow: "var(--shadow-sm)",
};
const muted: CSSProperties = { color: "var(--ink-muted)" };
const focusClass = "underline rounded-sm focus-visible:outline focus-visible:outline-[var(--focus-ring)] focus-visible:outline-offset-4";
const numeric = new Intl.NumberFormat("en-ZA", { maximumFractionDigits: 1 });
const integer = new Intl.NumberFormat("en-ZA", { maximumFractionDigits: 0 });
const date = (iso: string) => new Intl.DateTimeFormat("en-ZA", {
  timeZone: "Africa/Johannesburg", day: "numeric", month: "short", year: "numeric",
}).format(new Date(iso));
const timestamp = (iso: string) => new Intl.DateTimeFormat("en-ZA", {
  timeZone: "Africa/Johannesburg", day: "numeric", month: "short", year: "numeric",
  hour: "2-digit", minute: "2-digit", hour12: false,
}).format(new Date(iso));

class ReportError extends Error {
  constructor(readonly kind: Failure) {
    super("The weekly report could not be verified.");
    this.name = "ReportError";
  }
}

async function loadReport(): Promise<Report> {
  let response: Response;
  try {
    response = await apiRequest("GET", "/api/admin/funnel");
  } catch (error) {
    // apiRequest exposes HTTP status as a prefix; never render its private body.
    const status = error instanceof Error ? /^(\d{3}):/.exec(error.message)?.[1] : undefined;
    throw new ReportError(status === "401" ? "unauthorized" : status === "403"
      ? "forbidden" : status === "503" ? "service" : "network");
  }
  try {
    return funnelReportSchema.parse(await response.json());
  } catch {
    throw new ReportError("malformed");
  }
}

function usable(reading: Reading, unit: Metric["unit"]) {
  return reading.value !== null && !(unit === "percent" && reading.denominator === 0);
}

function display(reading: Reading, unit: Metric["unit"]) {
  if (!usable(reading, unit)) return "Unavailable";
  return unit === "percent"
    ? `${numeric.format(reading.value!)}%`
    : `${integer.format(reading.value!)} members`;
}

function change(metric: Metric) {
  if (!usable(metric.current, metric.unit) || !usable(metric.previous, metric.unit)) {
    return "Unavailable — two comparable weeks are required";
  }
  const delta = metric.current.value! - metric.previous.value!;
  const rounded = Number(delta.toFixed(metric.unit === "percent" ? 1 : 0));
  const sign = rounded > 0 ? "+" : rounded < 0 ? "−" : "";
  return `${sign}${numeric.format(Math.abs(rounded))} ${metric.unit === "percent" ? "percentage points" : "members"}`;
}

function ReadingValue({ reading, unit }: { reading: Reading; unit: Metric["unit"] }) {
  return (
    <>
      <p className={usable(reading, unit) ? "mono-lg" : "heading-md"} style={{ overflowWrap: "anywhere" }}>
        {display(reading, unit)}
      </p>
      {unit === "percent" && (
        <p className="body-sm" style={{ ...muted, marginTop: "var(--space-1)" }}>
          {reading.denominator === 0
            ? "No denominator — no rate"
            : reading.numerator !== undefined && reading.denominator !== undefined
              ? `${integer.format(reading.numerator)} / ${integer.format(reading.denominator)}`
              : "Numerator / denominator unavailable"}
        </p>
      )}
      {reading.value === null && reading.denominator !== 0 && (
        <p className="body-sm" style={muted}>Not measured or not available from this source.</p>
      )}
    </>
  );
}

function WeekDates({ week }: { week: Report["weeks"]["current"] }) {
  // The server's end boundary is exclusive; show the final included calendar day.
  const lastDay = new Date(new Date(week.to).getTime() - 1).toISOString();
  return (
    <>
      <time dateTime={week.from}>{date(week.from)}</time>
      {" – "}
      <time dateTime={lastDay}>{date(lastDay)}</time>
    </>
  );
}

function SyncBreakdown({ metric }: { metric: Metric }) {
  return (
    <div style={{
      ...stack, padding: "var(--space-4)", background: "var(--surface-sunken)",
      borderRadius: "var(--radius-sm)",
    }}>
      <h3 className="heading-sm">Sync outcome breakdown</h3>
      <div className="grid grid-cols-1 md:grid-cols-2" style={{ gap: "var(--space-5)" }}>
        {(["current", "previous"] as const).map(period => (
          <div key={period} style={{ ...stack, gap: "var(--space-2)" }}>
            <p className="heading-sm">{period === "current" ? "Current complete week" : "Prior complete week"}</p>
            <dl className="body-sm" style={{ ...stack, gap: "var(--space-1)" }}>
              {([
                ["dataSynced", "Data synced"],
                ["noNewData", "No new data"],
                ["failed", "Failed"],
              ] as const).map(([key, label]) => (
                <div key={key} className="flex flex-wrap justify-between" style={{ gap: "var(--space-2)" }}>
                  <dt>{label}</dt>
                  <dd className="mono">
                    {metric[period][key] === undefined ? "Unavailable" : integer.format(metric[period][key])}
                  </dd>
                </div>
              ))}
            </dl>
          </div>
        ))}
      </div>
      <p className="body-sm" style={muted}>
        Acknowledgement is not proof of new activity. “No new data” is shown separately;
        missing outcome counts are unavailable, not zero.
      </p>
    </div>
  );
}

const failures: Record<Failure, { title: string; detail: string }> = {
  unauthorized: { title: "Sign in again", detail: "Your session could not be verified. Sign in before requesting owner figures." },
  forbidden: { title: "Owner access required", detail: "The server has not authorized this account to view the owner report." },
  service: { title: "Reporting service temporarily unavailable", detail: "The reporting service returned 503. Try again when the service is available." },
  malformed: { title: "Report response could not be verified", detail: "The response did not match the approved five-KPI report schema. No figures from this response are displayed." },
  network: { title: "Could not load the weekly report", detail: "The request could not be completed. Check your connection and try again." },
};

export default function FunnelReport() {
  const { user, isLoading: authLoading } = useAuth();
  const report = useQuery({
    queryKey: ["/api/admin/funnel", user?.id],
    queryFn: loadReport,
    enabled: !!user?.id && !authLoading,
    staleTime: 0,
    gcTime: 0,
    retry: false,
    placeholderData: undefined,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  // Owner authorization is exclusively server-side. Never show stale private
  // values during revalidation, auth transitions, or errors.
  const loading = authLoading || (!!user && (report.isLoading || report.isFetching));
  const data = user && !loading && report.isSuccess && !report.isError ? report.data : undefined;
  const failure = !user ? "unauthorized"
    : report.error instanceof ReportError ? report.error.kind : "network";
  const errorCopy = failures[failure];

  return (
    <div style={{
      minHeight: "var(--pulse-preview-min-height)", background: "var(--bg)", color: "var(--ink)",
      fontFamily: "var(--font-sans)", padding: "var(--space-5)",
      paddingBottom: "calc(var(--space-16) + var(--space-8))",
    }}>
      <div style={{ ...stack, gap: "var(--space-6)", maxWidth: "var(--pulse-preview-content-width)", marginInline: "auto" }}>
        <nav aria-label="Owner report navigation" className="flex flex-wrap" style={{ gap: "var(--space-5)" }}>
          <Link href="/growth-review" className={focusClass}>Growth review</Link>
          <Link href="/admin/activation" className={focusClass}>Activation report</Link>
        </nav>
        <header style={{ ...stack, gap: "var(--space-2)" }}>
          <p className="label" style={muted}>FayaFlex · Owner report</p>
          <h1 className="display-md">Weekly engagement funnel</h1>
          <p className="body">
            Five measures of engagement, with the evidence behind each.
            These are separate KPIs, not a single conversion funnel or a claim that members are activated.
          </p>
        </header>

        {/* Preserve a selected file across the focus recheck after the file picker closes. */}
        {user && report.isSuccess && !report.isError && (
          <div hidden={!data}>
            <StoreDownloads key={user.id} owner={user.id} />
          </div>
        )}
        {loading ? (
          <section style={panel} aria-busy="true" aria-label="Loading weekly engagement report">
            <p role="status" className="body">Verifying owner access and loading weekly figures…</p>
            <Skeleton style={{ height: "var(--space-8)", background: "var(--surface-sunken)" }} />
            <Skeleton style={{ height: "var(--space-16)", background: "var(--surface-sunken)" }} />
            <Skeleton style={{ height: "var(--space-16)", background: "var(--surface-sunken)" }} />
          </section>
        ) : !data ? (
          <section style={panel} role="alert">
            <h2 className="heading-lg">{errorCopy.title}</h2>
            <p className="body">{errorCopy.detail}</p>
            <p className="body-sm" style={muted}>No cached weekly figures are displayed.</p>
            <div className="flex flex-wrap items-center" style={{ gap: "var(--space-4)" }}>
              <PulseButton variant="secondary" disabled={!user || report.isFetching} onClick={() => void report.refetch()}>
                Try again
              </PulseButton>
              {failure === "unauthorized" && <Link href="/auth" className={focusClass}>Go to sign in</Link>}
            </div>
          </section>
        ) : (
          <>
            <section style={panel} aria-labelledby="funnel-weeks">
              <div className="flex flex-wrap items-center justify-between" style={{ gap: "var(--space-3)" }}>
                <h2 id="funnel-weeks" className="heading-md">Two complete weeks</h2>
                <PulseButton variant="secondary" size="sm" onClick={() => void report.refetch()} disabled={report.isFetching}>
                  Refresh report
                </PulseButton>
              </div>
              <dl className="grid grid-cols-1 md:grid-cols-2 body" style={{ gap: "var(--space-4)" }}>
                <div><dt className="label" style={muted}>CURRENT COMPLETE WEEK</dt><dd><WeekDates week={data.weeks.current} /></dd></div>
                <div><dt className="label" style={muted}>PRIOR COMPLETE WEEK</dt><dd><WeekDates week={data.weeks.previous} /></dd></div>
              </dl>
              <p className="body-sm" style={muted}>
                Africa/Johannesburg (SAST, UTC+02:00). Dates above are inclusive calendar dates;
                reporting boundaries include the start and exclude the end. As of{" "}
                <time dateTime={data.asOf}>{timestamp(data.asOf)} SAST</time>.
              </p>
            </section>

            <section aria-labelledby="funnel-metrics" style={stack}>
              <div style={{ ...stack, gap: "var(--space-1)" }}>
                <h2 id="funnel-metrics" className="heading-lg">Engagement measures</h2>
                <p className="body-sm" style={muted}>
                  Changes compare current with prior week. Rates use percentage points, counts use members.
                  Zero is a measured value; unavailable is not zero. An unavailable source does not hide other KPIs.
                </p>
              </div>
              {funnelIds.map(id => {
                const metric = data.metrics.find(row => row.id === id)!;
                return (
                  <article key={id} style={panel} aria-labelledby={`funnel-${id}`}>
                    <div className="flex flex-wrap justify-between items-start" style={{ gap: "var(--space-2)" }}>
                      <h3 id={`funnel-${id}`} className="heading-md">{metric.label}</h3>
                      <p className="label" style={{
                        padding: "var(--space-1) var(--space-3)", borderRadius: "var(--radius-full)",
                        background: metric.status === "measured" ? "var(--brand-tint)" : "var(--surface-sunken)",
                        color: "var(--ink)",
                      }}>
                        {metric.status === "measured" ? "Measured" : metric.status === "estimate" ? "Estimate" : "Unavailable"}
                      </p>
                    </div>
                    <p className="body-sm" style={muted}>
                      Source: {metric.source === "database" ? "Database" : "PostHog"}
                    </p>
                    <p className="body">{metric.detail || "No additional methodology was supplied for this measure."}</p>
                    <dl className="grid grid-cols-1 md:grid-cols-3" style={{ gap: "var(--space-4)" }}>
                      <div><dt className="body-sm" style={muted}>Current complete week</dt><dd><ReadingValue reading={metric.current} unit={metric.unit} /></dd></div>
                      <div><dt className="body-sm" style={muted}>Prior complete week</dt><dd><ReadingValue reading={metric.previous} unit={metric.unit} /></dd></div>
                      <div>
                        <dt className="body-sm" style={muted}>Week-on-week change</dt>
                        <dd className="body">{change(metric)}</dd>
                      </div>
                    </dl>
                    {metric.id === "syncAcknowledgement" && <SyncBreakdown metric={metric} />}
                  </article>
                );
              })}
            </section>

            {user && <InviteOutcomes key={user.id} owner={user.id} />}
            <section style={panel} aria-labelledby="funnel-limits">
              <h2 id="funnel-limits" className="heading-md">Sources, estimates and limits</h2>
              <p className="body-sm">
                Database and PostHog measures have different coverage. Read each measure’s source, status and
                definition before comparing results. Estimates are not verified member activation.
                No denominator means no rate; a missing value or outcome count is never filled with zero.
              </p>
              {data.limitations.length > 0 ? (
                <ul className="list-disc body-sm" style={{ ...stack, gap: "var(--space-2)", paddingLeft: "var(--space-5)" }}>
                  {data.limitations.map((limitation, index) => <li key={index}>{limitation}</li>)}
                </ul>
              ) : <p className="body-sm" style={muted}>The source supplied no additional limitations. This does not establish complete coverage.</p>}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
