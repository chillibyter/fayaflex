import { useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import "./styles/tokens.css";
import ReactionBar, { FeedCommentButton, type Reaction, type ReactionCounts, type ReactionAnalytics } from "./components/ReactionBar";
import { PulseButton } from "./components/ui/pulse-button";

type Mode = "successful" | "failure" | "deferred";
function Fixture({ theme, mode }: { theme: string; mode: Mode }) {
  const [identity, setIdentity] = useState(0);
  const [snapshot, setSnapshot] = useState<{ counts: ReactionCounts; selection: Reaction | null }>({
    counts: { strong: 14, fire: 9, clap: 0 }, selection: "strong",
  });
  const [calls, setCalls] = useState(0);
  const [events, setEvents] = useState<unknown[]>([]);
  const [haptics, setHaptics] = useState(0);
  const [hapticFails, setHapticFails] = useState(false);
  const deferred = useRef<Array<{ resolve: () => void; reject: () => void }>>([]);
  const analytics: ReactionAnalytics = (event, properties) => {
    setEvents(previous => [...previous, { event, properties }]);
  };
  return (
    <article data-testid={`reaction-${theme}-${mode}`}>
      <h3>{mode} · isolated fixture</h3>
      <ReactionBar
        variant="reactions"
        identityKey={`${theme}-${mode}-${identity}`}
        counts={snapshot.counts}
        selection={snapshot.selection}
        location={theme === "dark" ? "home_feed" : "team_feed"}
        onPersist={async () => {
          setCalls(value => value + 1);
          if (mode === "deferred") {
            await new Promise<void>((resolve, reject) => deferred.current.push({
              resolve, reject: () => reject(new Error("Fixture failure")),
            }));
          } else {
            await new Promise(resolve => setTimeout(resolve, 450));
            if (mode === "failure") throw new Error("Fixture failure");
          }
        }}
        analytics={analytics}
        onHaptic={async () => {
          setHaptics(value => value + 1);
          if (hapticFails) throw new Error("Unsupported fixture haptic");
        }}
      />
      <div className="pulse-reaction-preview-controls">
        {mode === "deferred" && (
          <>
            <PulseButton size="sm" variant="secondary" onClick={() => deferred.current.shift()?.resolve()}>Resolve save</PulseButton>
            <PulseButton size="sm" variant="secondary" onClick={() => deferred.current.shift()?.reject()}>Reject save</PulseButton>
            <PulseButton size="sm" variant="ghost" onClick={() => setSnapshot(value => ({ ...value, counts: { ...value.counts } }))}>Clone props</PulseButton>
            <PulseButton size="sm" variant="ghost" onClick={() => setSnapshot({ counts: { strong: 31, fire: 8, clap: 2 }, selection: "clap" })}>Replace server props</PulseButton>
            <PulseButton size="sm" variant="ghost" onClick={() => setSnapshot({ counts: { strong: 13, fire: 10, clap: 0 }, selection: "fire" })}>Publish saved switch</PulseButton>
            <PulseButton size="sm" variant="ghost" onClick={() => {
              setIdentity(value => value + 1);
              setSnapshot({ counts: { strong: 1, fire: 0, clap: 0 }, selection: null });
            }}>Switch identity</PulseButton>
          </>
        )}
        <PulseButton size="sm" variant="ghost" aria-pressed={hapticFails} onClick={() => setHapticFails(value => !value)}>Simulate haptic failure</PulseButton>
      </div>
      <output data-testid="persistence-calls">Persistence calls: {calls}</output>
      <output data-testid="confirmed-events">{JSON.stringify(events)}</output>
      <output data-testid="haptic-calls">Haptic calls: {haptics}</output>
    </article>
  );
}
function FeedExample({ dark }: { dark: boolean }) {
  const [expanded, toggle] = useState(false);
  return <section data-theme={dark ? "dark" : "light"}>
    <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
      <ReactionBar identityKey="example" counts={{ strong: 2, fire: 4, clap: 1 }}
        selection={dark ? "strong" : null} onPersist={async () => {}}
        analytics={() => {}} onHaptic={() => {}} />
      <FeedCommentButton postId={dark ? "dark" : "light"} count={3}
        expanded={expanded} onClick={() => toggle(!expanded)} />
    </div>
    {expanded && <span>Comments open</span>}
  </section>;
}
function Preview() {
  return (
    <main>
      <FeedExample dark={false} />
      <FeedExample dark />
      <h1>ReactionBar · Edition 04</h1>
      <p>Fictional counts and local promises only. Injected analytics/haptics record here, never in production telemetry or native plugins. No real data is read or saved.</p>
      {(["light", "dark"] as const).map(theme => (
        <section key={theme} data-theme={theme} aria-label={`${theme} reaction fixtures`}>
          <h2>{theme === "light" ? "Light" : "Dark"} theme</h2>
          {(["successful", "failure", "deferred"] as const).map(mode => <Fixture key={mode} theme={theme} mode={mode} />)}
        </section>
      ))}
    </main>
  );
}
if (import.meta.env.DEV) {
  const root = document.getElementById("root");
  if (root) createRoot(root).render(<Preview />);
}
