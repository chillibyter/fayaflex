import { Link } from "wouter";
import { ArrowLeft, RefreshCw, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useAuth } from "@/hooks/use-auth";
import { useGrowthOverview } from "@/hooks/use-growth-overview";
import { ProgressRequestError, type GrowthOverview } from "@/lib/growth-progress";
import "@/components/challenge-experience.css";
import "./growth-review.css";

const metrics: Array<[keyof GrowthOverview["overview"], string]> = [
  ["accounts", "Member accounts"],
  ["withActivity", "Members with recorded activity"],
  ["connected", "Members with a health connection"],
  ["active7", "Recorded activity · last 7 days"],
  ["active30", "Recorded activity · last 30 days"],
  ["prior30", "Recorded activity · previous 30 days"],
  ["returning30", "Recorded activity · both 30-day periods"],
  ["firstValue24h", "First positive evidence within 24 hours"],
  ["eligible24h", "Accounts eligible for 24-hour observation"],
  ["teams", "Teams"],
  ["soloTeams", "Single-member teams"],
  ["posts30", "Posts · last 30 days"],
  ["likes30", "Likes · last 30 days"],
  ["comments30", "Comments · last 30 days"],
];
const plans = [
  {
    day: "30", title: "Establish a trustworthy starting point",
    tasks: [
      "Manually review possible test accounts; owner accounts are excluded, test accounts are not automatically identifiable.",
      "Walk through signup, provider permissions and first positive activity with a small volunteer group.",
      "Review failed or uncertain deliveries before considering any follow-up. A delivery status is not proof a message was read.",
    ],
    links: [{ href: "/track?tab=devices", label: "Review device setup" }, { href: "/global-challenges", label: "Review challenges" }],
  },
  {
    day: "60", title: "Help small teams participate together",
    tasks: [
      "Review single-member teams and teams with few active members; ask captains about barriers through your existing process.",
      "Use the existing team invite flow with willing members. Agree on a manageable shared challenge.",
      "Compare recorded activity across review periods and collect feedback; do not interpret app opens as activity.",
    ],
    links: [{ href: "/teams", label: "Open teams and invites" }, { href: "/global-challenges", label: "Open challenges" }],
  },
  {
    day: "90", title: "Review evidence before expanding",
    tasks: [
      "Compare weekly membership and overlapping activity periods; document small samples and measurement limitations.",
      "Ask participating captains what helped and what did not. Record findings outside this read-only review.",
      "Choose whether to repeat or adjust the challenge format. Do not infer revenue, retention rates or health accuracy from these counts.",
    ],
    links: [{ href: "/teams", label: "Review participating teams" }, { href: "/global-challenges", label: "Plan the next challenge" }],
  },
];
const number = (value: number) => value.toLocaleString("en-ZA");

export default function GrowthReview() {
  const { user } = useAuth();
  const review = useGrowthOverview(user?.id);
  // Cached success is never displayed during authorization revalidation or errors.
  const data = review.isSuccess && !review.isFetching ? review.data : undefined;
  const status = review.error instanceof ProgressRequestError ? review.error.status : undefined;
  return (
    <div className="faya-intuitive growth-review">
      <div className="review-shell">
        <nav className="review-nav" aria-label="Growth review navigation">
          <Link href="/global-challenges" className="inline-flex items-center gap-2"><ArrowLeft size={15} /> Global challenges</Link>
          <span className="inline-flex items-center gap-2"><ShieldCheck size={15} /> Owner review</span>
        </nav>
        <header className="review-hero">
          <p className="review-eyebrow">FayaFlex / 90-day working plan</p>
          <h1>Grow the community.<br />Keep the trust.</h1>
          <p className="review-sub">A read-only view of recorded activity, team participation and delivery outcomes. Start with what we can verify, then decide what to do next.</p>
        </header>
        {review.isFetching || review.isLoading ? (
          <section className="review-section space-y-4" aria-busy="true" aria-label="Loading growth review">
            <p role="status">Verifying owner access and loading the latest review…</p>
            <Skeleton className="h-6 w-2/3" /><Skeleton className="h-48 w-full" />
          </section>
        ) : !data ? (
          <section className="review-section review-state" role="alert">
            <h2>{status === 401 ? "Sign in again" : status === 403 ? "Owner access required" : "Review unavailable"}</h2>
            <p className="review-note">{status === 401 ? "Your session could not be verified. No growth data is displayed." : status === 403 ? "This review is restricted to the platform owner. No growth data is displayed." : "We could not verify and load the overview. No cached figures are shown."}</p>
            <div className="flex flex-wrap items-center gap-4">
              <Button variant="outline" onClick={() => void review.refetch()}>Try again</Button>
              {status === 401 && <Link href="/auth">Go to sign in</Link>}
            </div>
          </section>
        ) : (
          <>
            <div className="review-toolbar">
              <p>As of {new Intl.DateTimeFormat("en-ZA", { dateStyle: "medium", timeStyle: "short", timeZone: data.timezone }).format(new Date(data.asOf))} SAST · {data.timezone}</p>
              <Button variant="outline" size="sm" onClick={() => void review.refetch()}><RefreshCw className="mr-2 h-3.5 w-3.5" /> Refresh overview</Button>
            </div>
            <section className="review-section review-limitations">
              <h2>Read the numbers with care</h2>
              <ul>
                <li>Platform owner accounts are excluded. Test accounts cannot be automatically identified.</li>
                <li>Activity means recorded activity, not app opens. These counts do not establish health-data accuracy.</li>
                <li>First value within 24 hours uses persisted first positive evidence conservatively, excludes pre-signup activity dates, and is shown alongside the eligible account count.</li>
                <li>Overlapping 30-day activity counts are not a cohort retention rate. No revenue is measured here.</li>
                {data.limitations.map((limitation, index) => <li key={index}>{limitation}</li>)}
              </ul>
            </section>
            <div className="review-tables">
              <section className="review-section">
                <h2>Community overview</h2>
                <p className="review-note">Server-provided counts; no estimated or projected figures.</p>
                <table><caption>Members, recorded activity and community actions</caption><thead><tr><th scope="col">Measure</th><th scope="col">Count</th></tr></thead><tbody>{metrics.map(([key, label]) => <tr key={key}><td>{label}</td><td>{number(data.overview[key])}</td></tr>)}</tbody></table>
              </section>
              <div className="min-w-0">
                <section className="review-section">
                  <h2>Weekly membership</h2>
                  <table><caption>Weekly member counts as reported by the server</caption><thead><tr><th scope="col">Week</th><th scope="col">Members</th></tr></thead><tbody>{data.weekly.length ? data.weekly.map((week, i) => <tr key={`${week.week}-${i}`}><td>{week.week}</td><td>{number(week.members)}</td></tr>) : <tr><td colSpan={2}>No weekly records available yet.</td></tr>}</tbody></table>
                </section>
                <section className="review-section">
                  <h2>Delivery outcomes</h2>
                  <p className="review-note">Reported delivery statuses, not opens, reads or verified engagement. This page does not send or retry messages.</p>
                  <table><caption>Delivery records by status</caption><thead><tr><th scope="col">Status</th><th scope="col">Count</th></tr></thead><tbody>{data.deliveries.length ? data.deliveries.map((delivery, i) => <tr key={`${delivery.status}-${i}`}><td className="break-words">{delivery.status.replace(/_/g, " ")}</td><td>{number(delivery.count)}</td></tr>) : <tr><td colSpan={2}>No delivery records available.</td></tr>}</tbody></table>
                </section>
              </div>
            </div>
            <section className="review-section">
              <h2>Team participation</h2>
              <p className="review-note">Member and active-member counts as reported by the overview. Team names open the existing team page; no individual health values are exposed here.</p>
              <div className="review-table-wrap"><table><caption>Team-level participation counts</caption><thead><tr><th scope="col">Team</th><th scope="col">Members</th><th scope="col">Active members</th></tr></thead><tbody>{data.teamHealth.length ? data.teamHealth.map(team => <tr key={team.teamId}><td><Link href={`/teams/${encodeURIComponent(team.teamId)}`} className="underline">{team.name}</Link></td><td>{number(team.members)}</td><td>{number(team.activeMembers)}</td></tr>) : <tr><td colSpan={3}>No teams to review yet. <Link href="/teams" className="underline">Open teams</Link></td></tr>}</tbody></table></div>
            </section>
            <section className="review-section">
              <p className="review-eyebrow mb-2">Manual review guide · not execution status</p>
              <h2>The next 90 days</h2>
              <p className="review-note">These are proposed manual checklists, not completed work. Links open existing tools; this page does not save checklist progress, invite members or launch campaigns.</p>
              {plans.map(plan => <article key={plan.day} className="review-plan"><div className="review-day">{plan.day}<small>Days</small></div><div><h3>{plan.title}</h3><ul aria-label={`Day ${plan.day} manual checklist`}>{plan.tasks.map(task => <li key={task}>{task}</li>)}</ul><div className="review-links">{plan.links.map(link => <Link key={link.href} href={link.href}>{link.label} →</Link>)}</div></div></article>)}
            </section>
          </>
        )}
      </div>
    </div>
  );
}
