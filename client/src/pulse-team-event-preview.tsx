import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import TeamEventCard from "./components/TeamEventCard";

// Fictional static specimens only; no records are fetched or auto-posted.
const timestamp = "2026-10-14T09:12:00Z";
function Preview() {
  return (
    <main>
      <h1>TeamEventCard · Edition 04</h1>
      <p>Exported flame and trophy artwork, plus the supplied filled join icon. Profile links enter the real app; normal authentication applies.</p>
      {(["light", "dark"] as const).map(theme => (
        <section key={theme} data-theme={theme} aria-label={`${theme} theme event specimens`}>
          <h2>{theme === "light" ? "Light" : "Dark"} theme</h2>
          <TeamEventCard
            participant={{ name: "Lina Arden", userId: "specimen-lina" }}
            eventText="synced activity"
            meta="Morning Crew · Activity source updated"
            occurredAtISO={timestamp}
            relativeTime="12m"
            data-testid={`event-${theme}-default`}
          />
          <TeamEventCard
            variant="flame"
            participant={{ name: "Rhea Tate", userId: "specimen-rhea" }}
            eventText="set a new personal best"
            meta="5:42 pace · 8 seconds faster · Morning Crew"
            occurredAtISO={timestamp}
            relativeTime="28m"
            data-testid={`event-${theme}-flame`}
          />
          <TeamEventCard
            variant="rank"
            participant={{ name: "Milo Keene", userId: "specimen-milo" }}
            eventText="helped the team move up 2 places"
            meta="Now #4 in the October challenge"
            occurredAtISO={timestamp}
            relativeTime="1h"
            data-testid={`event-${theme}-rank`}
          />
          <TeamEventCard
            variant="join"
            participant={{ name: "Jules North", userId: "specimen-jules" }}
            eventText="joined Morning Crew"
            meta="A new teammate has joined the challenge"
            occurredAtISO={timestamp}
            relativeTime="4h"
            data-testid={`event-${theme}-join`}
          />
          <TeamEventCard
            variant="rank"
            headingLevel="h4"
            participant={{ name: "Alexandra Riverstone-Montgomery", userId: "specimen/long name" }}
            eventText="helped the team reach its highest challenge position this season"
            meta="LongMetadataWithoutSpacesToVerifyWrappingOnNarrowScreens · A deliberately extended team challenge description that should remain readable"
            occurredAtISO={timestamp}
            relativeTime="1d"
            data-testid={`event-${theme}-long`}
          />
          <TeamEventCard
            variant="flame"
            participant={{ name: "Ellis Vale", userId: "specimen-ellis" }}
            eventText="reached a streak milestone"
            meta="Invalid timestamp fixture · no relative time should be claimed"
            occurredAtISO="not-a-timestamp"
            relativeTime="just now"
            data-testid={`event-${theme}-invalid-time`}
          />
        </section>
      ))}
    </main>
  );
}

if (import.meta.env.DEV) {
  const root = document.getElementById("root");
  if (root) createRoot(root).render(<Preview />);
}
