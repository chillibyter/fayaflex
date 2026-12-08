import { useId } from "react";
import { contributionPercent } from "@shared/contribution";
import "@/styles/contribution-pair.css";

export interface ContributionPairProps {
  label: string;
  yourLabel?: string;
  total?: number | null;
  you?: number | null;
  compact?: boolean;
  period?: string;
  /** Non-monthly scopes use an explicit, already-formatted date window. */
  periodLabel?: string;
  scopeLabel?: string;
  loggingPrompt?: boolean;
  totalTestId?: string;
  /** Tight layout: smaller padding and no explanatory captions. */
  dense?: boolean;
}

export function currentContributionPeriod() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
}

export function contributionPeriodLabel(period: string | undefined) {
  if (!period || !/^\d{4}-(0[1-9]|1[0-2])$/.test(period)) return "Monthly period unavailable";
  const month = new Date(2000, Number(period.slice(5)) - 1, 1).toLocaleDateString("en-GB", { month: "long" });
  return `${month} ${period.slice(0, 4)} (${period})`;
}

const validNumber = (value: unknown): value is number =>
  typeof value === "number" && Number.isFinite(value) && value >= 0;

/** Unknown or inconsistent inputs deliberately have no determinate share. */
export default function ContributionPair({
  label, yourLabel = "You", total, you, compact = false, period, totalTestId,
  scopeLabel = "monthly total", periodLabel, loggingPrompt = true, dense = false,
}: ContributionPairProps) {
  const labelId = useId();
  const percent = validNumber(total) && validNumber(you) ? contributionPercent(total, you) : null;
  const totalText = validNumber(total) ? total.toLocaleString("en-GB") : "Unavailable";
  const youText = validNumber(you) ? you.toLocaleString("en-GB") : "Unavailable";
  const percentage = percent === null ? null : percent > 0 && percent < 0.1
    ? "<0.1" : percent.toLocaleString("en-GB", { maximumFractionDigits: 1 });
  return (
    <div
      className={`ff-contribution${compact ? " ff-contribution--compact" : ""}${dense ? " ff-contribution--dense" : ""}`}
      role="group"
      aria-labelledby={labelId}
      data-testid="contribution-pair"
    >
      <dl className="ff-contribution__header">
        <dt id={labelId} className="ff-contribution__label">{label}</dt>
        <dd className="ff-contribution__total" data-testid={totalTestId}>{totalText}</dd>
      </dl>
      {!dense && (periodLabel || period) && <p className="ff-contribution__caption">{periodLabel || contributionPeriodLabel(period)}</p>}
      {percent !== null ? (
        <>
          <div
            className="ff-contribution__bar"
            role="progressbar"
            aria-label={`${label}: your share of ${scopeLabel}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={percent}
            aria-valuetext={`${yourLabel}: ${youText} of ${totalText}. Your share of ${scopeLabel}: ${percentage}%`}
          >
            <div className="ff-contribution__fill" style={{ width: `${percent}%` }} />
          </div>
          <dl className="ff-contribution__share">
            <div><dt>{yourLabel}: </dt><dd>{youText}{compact && ` of ${totalText}`}</dd></div>
            <div><dt className="sr-only">Your share of {scopeLabel}: </dt><dd className="ff-contribution__share-pct">{percentage}%</dd></div>
          </dl>
          {dense ? (loggingPrompt && percent === 0 && <p className="ff-contribution__caption">Start logging to contribute.</p>) : <p className="ff-contribution__caption">
            {compact ? `Share of ${scopeLabel}` : ""}
            {!loggingPrompt ? (compact ? "" : `Share of ${scopeLabel}`) :
              compact ? (percent === 0 ? " · Start logging to contribute." : "") :
              percent === 0 ? "Start logging to contribute." :
              percent < 25 ? "Keep logging to close the gap." :
              percent <= 50 ? "Every contribution counts." : "You're making a strong contribution."}
          </p>}
        </>
      ) : <p className="ff-contribution__caption">Your contribution unavailable</p>}
    </div>
  );
}
