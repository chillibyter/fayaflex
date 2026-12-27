import { useState } from "react";
import { chooseActivation } from "@/lib/activation-action";
import { Link } from "wouter";
import { useActivationProgress } from "@/hooks/use-activation-progress";
import "@/styles/pulse-setup.css";

type SetupProgressStripProps = { userId: string };

/** Key the entire stateful surface by account, including local dismissal state. */
export default function SetupProgressStrip({ userId }: SetupProgressStripProps) {
  return userId ? <AccountSetupProgress key={userId} userId={userId} /> : null;
}

function AccountSetupProgress({ userId }: SetupProgressStripProps) {
  const progress = useActivationProgress(userId);
  const storageKey = `fayaflex_pulse_setup_dismissed_${userId}`;
  const [dismissal, setDismissal] = useState(() => {
    try {
      return { saved: localStorage.getItem(storageKey) === "true", error: "" };
    } catch {
      return { saved: false, error: "Your setup display preference could not be loaded on this device." };
    }
  });

  // Cached success is not fresh verification while the hook is fetching.
  // These three independent booleans are deliberately NOT legacy activation.
  const checking = progress.isLoading || progress.isFetching;
  const verified = progress.isSuccess && !checking && !progress.isError && !!progress.data;
  const steps = [
    {
      id: "health",
      label: "Connect health data",
      done: verified && progress.data?.healthConnected === true,
      href: "/track?tab=devices",
      meta: "Connect",
      doneMeta: "Connected",
    },
    {
      id: "workout",
      label: progress.data?.hasMeaningfulActivity ? "First activity" : "Log manually",
      done: verified && progress.data?.hasMeaningfulActivity === true,
      href: "/track?tab=manual",
      meta: "Steps or calories",
      doneMeta: "Recorded",
    },
    {
      id: "team",
      label: "Join or create a team",
      done: verified && progress.data?.teamJoined === true,
      href: verified && progress.data?.teamJoined ? "/teams" : "/team-selection",
      meta: "Optional",
      doneMeta: "Joined",
    },
  ];
  const completed = steps.filter(step => step.done).length;
  const complete = verified && completed === 3;
  const firstActivity = verified && !progress.data?.hasMeaningfulActivity;
  const firstIncomplete = firstActivity ? -1 : steps.findIndex(step => !step.done);

  if (complete && dismissal.saved) return null;

  function dismiss() {
    if (!complete) return;
    try {
      localStorage.setItem(storageKey, "true");
      setDismissal({ saved: true, error: "" });
    } catch {
      setDismissal({
        saved: false,
        error: "Your preference could not be saved on this device. Setup will stay visible; you can try again.",
      });
    }
  }

  return (
    <section className="pulse-setup" aria-label="Finish setup" aria-busy={checking} data-testid="pulse-setup">
      <div className="pulse-setup__header">
        <h2 className="pulse-setup__title">{firstActivity ? "Record your first activity" : "Finish setup"}</h2>
        {verified && <span className="pulse-setup__count" data-testid="pulse-setup-count">{completed} of 3</span>}
      </div>
      {checking ? (
        <>
          <p className="pulse-setup__message" role="status">Checking your setup progress…</p>
          <div className="pulse-setup__steps" aria-hidden="true">
            {[0, 1, 2].map(index => <div key={index} className="pulse-setup__skeleton" />)}
          </div>
        </>
      ) : !verified ? (
        <div className="pulse-setup__steps">
          <p className="pulse-setup__message" role="status">
            We couldn't verify your setup progress. No steps are marked complete.
          </p>
          <Link className="pulse-setup__step" href="/track?tab=devices" onClick={() => chooseActivation("connect_health")}>Connect health data</Link>
          <Link className="pulse-setup__step" href="/track?tab=manual" onClick={() => chooseActivation("log_activity")}>Log manually</Link>
          <button className="pulse-setup__action" type="button" onClick={() => void progress.refetch()}>
            Check progress again
          </button>
        </div>
      ) : (
        <>
          {firstActivity && <p className="pulse-setup__message">
            {progress.data?.healthConnected ? "Health is connected. Sync your steps or calories, or add them manually." : "Choose either option. You don’t need a device or team to log activity."}
          </p>}
          <ol className="pulse-setup__steps">
            {steps.map((step, index) => {
              const active = !step.done && index === firstIncomplete;
              const status = step.done ? "Complete" : active ? "Next step" : "Not complete";
              return (
                <li key={step.id}>
                  <Link
                    href={step.href}
                    onClick={event => {
                      if (event.ctrlKey || event.metaKey || event.shiftKey || event.altKey) return;
                      chooseActivation(step.id === "health" ? "connect_health" : step.id === "workout" ? "log_activity" : "join_team");
                    }}
                    className={[
                      "pulse-setup__step",
                      step.done && "pulse-setup__step--done",
                      active && "pulse-setup__step--active",
                    ].filter(Boolean).join(" ")}
                    aria-current={active ? "step" : undefined}
                    data-testid={`pulse-setup-${step.id}`}
                  >
                    <span className="pulse-setup__step-dot" aria-hidden="true">{step.done ? "✓" : ""}</span>
                    <span className="pulse-setup__step-label">{step.label}</span>
                    <span className="pulse-setup__step-meta" aria-hidden="true">{step.done ? step.doneMeta : step.meta}</span>
                    <span className="pulse-setup__sr-only"> — {status}</span>
                  </Link>
                </li>
              );
            })}
          </ol>
          {complete && (
            <button className="pulse-setup__action" type="button" onClick={dismiss} data-testid="pulse-setup-dismiss">
              Setup complete · Dismiss
            </button>
          )}
        </>
      )}
      {dismissal.error && <p className="pulse-setup__message" role="alert">{dismissal.error}</p>}
    </section>
  );
}
