import { useQuery } from "@tanstack/react-query";
import { Link } from "wouter";
import { useAuth } from "@/hooks/use-auth";
import { apiRequest } from "@/lib/queryClient";
import { ProgressRequestError } from "@/lib/growth-progress";
import { activationReportSchema } from "@shared/activationReport";
import { PulseButton } from "@/components/ui/pulse-button";
import { Skeleton } from "@/components/ui/skeleton";
import type { CSSProperties } from "react";

const sectionStyle: CSSProperties = {
  padding: "var(--space-6)",
  background: "var(--surface)",
  borderRadius: "var(--radius-md)",
  boxShadow: "var(--shadow-sm)",
};
const stackStyle: CSSProperties = {
  display: "flex",
  flexDirection: "column",
  gap: "var(--space-4)",
};
const cellStyle: CSSProperties = {
  padding: "var(--space-3)",
  verticalAlign: "top",
};
const number = (value: number) => value.toLocaleString("en-ZA");
const rate = (value: number, denominator: number) => denominator === 0
  ? "—"
  : new Intl.NumberFormat("en-ZA", { style: "percent", maximumFractionDigits: 1 }).format(value / denominator);
const utc = (value: string) => `${new Date(value).toLocaleString("en-GB", {
  dateStyle: "medium",
  timeStyle: "short",
  timeZone: "UTC",
})} UTC`;

export default function ActivationReport() {
  const { user, isLoading: authLoading } = useAuth();
  const report = useQuery({
    queryKey: ["/api/admin/activation", user?.id],
    enabled: !!user?.id,
    queryFn: async () => {
      try {
        const response = await apiRequest("GET", "/api/admin/activation");
        return activationReportSchema.parse(await response.json());
      } catch (error) {
        // Neither private server messages nor invalid response bodies reach UI.
        throw new ProgressRequestError(error);
      }
    },
    staleTime: 0,
    gcTime: 0,
    retry: false,
    refetchOnMount: "always",
    refetchOnWindowFocus: true,
  });
  // Authorization belongs to the API, not the client's isPlatformOwner flag.
  // A cached success is hidden for every revalidation and every error.
  const loading = authLoading || report.isLoading || report.isFetching;
  const data = user && !loading && report.isSuccess && !report.isError ? report.data : undefined;
  const status = report.error instanceof ProgressRequestError ? report.error.status : undefined;

  return (
    <div
      className="min-h-dvh"
      style={{
        background: "var(--bg)",
        color: "var(--ink)",
        fontFamily: "var(--font-sans)",
        padding: "var(--space-5)",
        paddingBottom: "calc(var(--space-16) + var(--space-8))",
      }}
    >
      <div className="mx-auto max-w-screen-lg" style={{ ...stackStyle, gap: "var(--space-6)" }}>
        <nav aria-label="Activation report navigation" className="flex flex-wrap justify-between" style={{ gap: "var(--space-4)" }}>
          <Link href="/growth-review" className="underline">Growth review</Link>
          <Link href="/admin/funnel" className="underline">Weekly funnel</Link>
          <Link href="/" className="underline">Home</Link>
        </nav>
        <header style={stackStyle}>
          <p className="label" style={{ color: "var(--ink-muted)" }}>FayaFlex · Owner report</p>
          <h1 className="display-md">Activation report</h1>
          <p className="body">
            How observed password-signup browser identities reach health connection and manual logging.
            A read-only view of the activity journey behind team challenges—not a count of activated members.
          </p>
        </header>

        {loading ? (
          <section style={{ ...sectionStyle, ...stackStyle }} aria-busy="true" aria-label="Loading activation report">
            <p role="status">Verifying owner access and loading the activation report…</p>
            <Skeleton style={{ height: "var(--space-6)" }} />
            <Skeleton style={{ height: "var(--space-16)" }} />
            <Skeleton style={{ height: "var(--space-10)" }} />
          </section>
        ) : !data ? (
          <section style={{ ...sectionStyle, ...stackStyle }} role="alert">
            <h2 className="heading-lg">
              {status === 401 || !user ? "Sign in again" : status === 403 ? "Owner access required" : "Activation report unavailable"}
            </h2>
            <p className="body">
              {status === 401 || !user
                ? "Your session could not be verified. No activation figures are displayed."
                : status === 403
                  ? "This report is restricted to the platform owner. No activation figures are displayed."
                  : "We could not verify and load the report. No cached or estimated figures are shown."}
            </p>
            <div className="flex flex-wrap items-center" style={{ gap: "var(--space-4)" }}>
              <PulseButton variant="secondary" disabled={!user || report.isFetching} onClick={() => void report.refetch()}>
                Try again
              </PulseButton>
              {(status === 401 || !user) && <Link href="/auth" className="underline">Go to sign in</Link>}
            </div>
          </section>
        ) : (
          <>
            <section style={{ ...sectionStyle, ...stackStyle }} aria-label="Report scope and freshness">
              <div className="flex flex-wrap items-center justify-between" style={{ gap: "var(--space-4)" }}>
                <h2 className="heading-lg">A mature 30-day signup cohort</h2>
                <PulseButton variant="secondary" size="sm" disabled={report.isFetching} onClick={() => void report.refetch()}>
                  Refresh report
                </PulseButton>
              </div>
              <dl className="body-sm" style={stackStyle}>
                <div><dt className="font-semibold">Source</dt><dd>PostHog · anonymous browser identities</dd></div>
                <div><dt className="font-semibold">As of</dt><dd><time dateTime={data.asOf}>{utc(data.asOf)}</time></dd></div>
                <div><dt className="font-semibold">Cohort starts, inclusive</dt><dd><time dateTime={data.cohortFrom}>{utc(data.cohortFrom)}</time></dd></div>
                <div><dt className="font-semibold">Cohort ends, exclusive</dt><dd><time dateTime={data.cohortTo}>{utc(data.cohortTo)}</time></dd></div>
              </dl>
              <p className="body-sm" style={{ color: "var(--ink-muted)" }}>
                Signups from 31 days before the report time to 1 day before it. Every included identity
                has a full {data.observationHours}-hour observation window after signup.
                Refresh rechecks access; the server result may be cached for up to 5 minutes.
              </p>
            </section>

            {data.counts.signups === 0 && (
              <section style={{ ...sectionStyle, ...stackStyle }} aria-label="Empty observed cohort">
                <h2 className="heading-lg">No observed eligible signup events</h2>
                <p className="body">
                  No eligible password-signup browser identities were observed in this cohort.
                  This does not mean FayaFlex has no users. Rates are unavailable without a signup denominator.
                </p>
              </section>
            )}

            <section style={{ ...sectionStyle, ...stackStyle }} aria-labelledby="activation-sequence-title">
              <h2 id="activation-sequence-title" className="heading-lg">Signup → connect health → log manually</h2>
              <p className="body-sm">
                The third step requires the manual save to follow the health connection.
                Connection and manual save must both occur within 24 hours of signup.
              </p>
              <div className="overflow-x-auto" role="region" aria-label="Activation steps table" tabIndex={0}>
                <table className="w-full border-collapse text-left body-sm">
                  <caption className="text-left" style={{ paddingBottom: "var(--space-3)", color: "var(--ink-muted)" }}>
                    Observed browser identities, not members. Every rate uses password-signup identities as its denominator.
                  </caption>
                  <thead>
                    <tr>
                      <th scope="col" style={cellStyle}>Step</th>
                      <th scope="col" style={cellStyle}>Browser IDs</th>
                      <th scope="col" style={cellStyle}>% of signup IDs</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[
                      { label: "1. Password signup", count: data.counts.signups },
                      { label: "2. Health connection within 24h", count: data.counts.connected },
                      { label: "3. Manual save after health connection, within 24h", count: data.counts.connectedManual },
                    ].map(row => (
                      <tr key={row.label}>
                        <th scope="row" style={cellStyle}>{row.label}</th>
                        <td className="font-mono tabular-nums" style={cellStyle}>{number(row.count)}</td>
                        <td className="font-mono tabular-nums" style={cellStyle}>{rate(row.count, data.counts.signups)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>

            <section style={{ ...sectionStyle, ...stackStyle }} aria-labelledby="activation-manual-title">
              <h2 id="activation-manual-title" className="heading-lg">Alternative path · signup → log manually</h2>
              <p className="body">
                Manual logging is possible without connecting health data. This is an alternative path,
                not a fourth sequential step. It includes qualifying manual saves whether or not health was connected.
              </p>
              <dl className="flex flex-wrap" style={{ gap: "var(--space-6)" }}>
                <div>
                  <dt className="body-sm">Signup IDs with a successful manual save within 24h</dt>
                  <dd className="mono-lg" style={{ marginTop: "var(--space-2)" }}>{number(data.counts.manual)}</dd>
                </div>
                <div>
                  <dt className="body-sm">Share of password-signup IDs</dt>
                  <dd className="mono-lg" style={{ marginTop: "var(--space-2)" }}>{rate(data.counts.manual, data.counts.signups)}</dd>
                </div>
              </dl>
              <p className="body-sm" style={{ color: "var(--ink-muted)" }}>
                The manual and connected paths overlap. Do not add them together.
                “—” means the signup denominator is zero, not a 0% conversion rate.
              </p>
            </section>

            <section style={{ ...sectionStyle, ...stackStyle }} aria-labelledby="activation-limitations-title">
              <h2 id="activation-limitations-title" className="heading-lg">Filters and limits</h2>
              <p className="body-sm">
                Server filters: <code>environment = production</code>, <code>instrumentation_test = false</code>,
                {" "}<code>schema_version = pulse_v1</code>. These are fixed filters, not controls on this page.
              </p>
              <ul className="list-disc body-sm" style={{ ...stackStyle, paddingLeft: "var(--space-5)" }}>
                <li>Anonymous browser IDs are not member accounts. One person may have several IDs; cross-device journeys are not joined.</li>
                <li>Signup coverage is password signup only, not all registration methods or returning logins.</li>
                <li>A successful manual save is not proof of a workout, positive activity, or verified first value. Zero-value saves may be included.</li>
                <li>A successful health connection or sync is not a new workout. Sync success alone does not establish new activity.</li>
                <li>This is not native iOS or Android coverage. Team joining, team participation and challenge outcomes are not measured here.</li>
                <li>Sampling and completeness are unknown to this report. Missing consent, blockers or missing events can affect the observed cohort.</li>
                <li>Flagged instrumentation tests are excluded. Unflagged tests may remain, and anonymous owner browsers cannot be reliably excluded.</li>
              </ul>
            </section>
          </>
        )}
      </div>
    </div>
  );
}
