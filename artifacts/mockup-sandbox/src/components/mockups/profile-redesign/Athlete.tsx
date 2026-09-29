import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, CSSProperties, ReactNode } from "react";
import {
  Activity, ArrowLeft, Bell, Camera, ChevronDown, ChevronRight, ChevronUp,
  Dumbbell, Flame, Footprints, HeartPulse, Home, MapPin, Plus, RefreshCw,
  Settings, Shield, Trophy, Upload, User, Users, X,
} from "lucide-react";
import { fitnessAvatars, profileFixture } from "./_shared/fixtures";
import "./_group.css";
import "./Athlete.css";

const fixture = profileFixture;
const sprite = `${import.meta.env.BASE_URL}avatars-sprite.webp`;
const ordinal = (number: number) => `${number}${number % 100 >= 11 && number % 100 <= 13 ? "th" : number % 10 === 1 ? "st" : number % 10 === 2 ? "nd" : number % 10 === 3 ? "rd" : "th"}`;
type Modal = "edit" | "settings" | "logout" | "delete" | "log" | null;
type ProfileDraft = { firstName: string; lastName: string; bio: string; city: string; bmr: string; avatarId: string; image: string | null };

function Avatar({ id, image, className = "", style }: { id: string; image: string | null; className?: string; style?: CSSProperties }) {
  const item = fitnessAvatars.find((avatar) => avatar.id === id) ?? fitnessAvatars[0];
  return <div aria-hidden="true" className={`athlete-avatar ${className}`} style={{ backgroundImage: `url(${image ?? sprite})`, backgroundSize: image ? "cover" : "500%", backgroundPosition: image ? "center" : `${item.col * 25}% ${item.row * 25}%`, ...style }} />;
}

function ModalFrame({ title, children, footer, close }: { title: string; children: ReactNode; footer?: ReactNode; close: () => void }) {
  const closeRef = useRef<HTMLButtonElement>(null);
  const closeAction = useRef(close);
  closeAction.current = close;
  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") closeAction.current(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);
  return <div className="athlete-modal-scrim" onMouseDown={(event) => { if (event.target === event.currentTarget) close(); }}>
    <div className="athlete-modal" role="dialog" aria-modal="true" aria-label={title}>
      <div className="athlete-modal-header"><h2>{title}</h2><button ref={closeRef} className="athlete-icon-button" aria-label="Close dialog" onClick={close}><X size={19} /></button></div>
      <div className="athlete-modal-scroll">{children}</div>
      {footer && <div className="athlete-modal-footer">{footer}</div>}
    </div>
  </div>;
}

export function Athlete() {
  const initial: ProfileDraft = {
    firstName: fixture.user.firstName, lastName: fixture.user.lastName, bio: "",
    city: "Boulder, Colorado, United States", bmr: String(fixture.user.bmr),
    avatarId: fixture.user.avatarId, image: null,
  };
  const [profile, setProfile] = useState<ProfileDraft>(initial);
  const [draft, setDraft] = useState<ProfileDraft>(initial);
  const [modal, setModal] = useState<Modal>(null);
  const [theme, setTheme] = useState<"light" | "dark" | "system">("light");
  const [privacy, setPrivacy] = useState<string>(fixture.user.routePrivacyDefault);
  const [scopeIndex, setScopeIndex] = useState(0);
  const [coachOpen, setCoachOpen] = useState(false);
  const [toast, setToast] = useState("");
  const uploadRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const avatarGridRef = useRef<HTMLDivElement>(null);
  const toastTimer = useRef<number | null>(null);
  const showToast = (message: string) => {
    if (toastTimer.current) window.clearTimeout(toastTimer.current);
    setToast(message);
    toastTimer.current = window.setTimeout(() => setToast(""), 3600);
  };
  useEffect(() => () => { if (toastTimer.current) window.clearTimeout(toastTimer.current); }, []);
  const previewRoute = (destination: string, label: string) => {
    setModal(null);
    showToast(`${label} opens at ${destination} in the live app. Preview only.`);
  };
  const destinationButton = (destination: string, label: string, children: ReactNode, className: string, key?: string) =>
    <button key={key ?? destination} type="button" data-destination={destination} className={className} onClick={() => previewRoute(destination, label)}>{children}</button>;
  const openEdit = () => { setDraft({ ...profile }); setModal("edit"); };
  const onFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { showToast("Choose an image file to preview."); return; }
    const reader = new FileReader();
    reader.onload = () => setDraft((previous) => ({ ...previous, image: String(reader.result) }));
    reader.readAsDataURL(file);
  };
  const saveDraft = () => {
    if (!draft.firstName.trim() || !draft.lastName.trim()) { showToast("First and last name are required."); return; }
    const bmrNumber = Number(draft.bmr);
    if (draft.bmr && (!Number.isFinite(bmrNumber) || bmrNumber < 500 || bmrNumber > 5000)) { showToast("BMR must be between 500 and 5,000 kcal."); return; }
    setProfile({ ...draft, firstName: draft.firstName.trim(), lastName: draft.lastName.trim() });
    setModal(null);
    showToast("Profile updated in this preview only. Nothing was saved to your account.");
  };
  const goals = [
    { label: "Calories", current: fixture.goals.calories.current, target: fixture.goals.calories.target, unit: "kcal" },
    { label: "Steps", current: fixture.goals.steps.current, target: fixture.goals.steps.target, unit: "steps" },
    { label: "Workout", current: fixture.goals.workout.current, target: fixture.goals.workout.target, unit: "session" },
  ];
  const scope = fixture.scopes[scopeIndex];
  const isDark = theme === "dark" || (theme === "system" && typeof window !== "undefined" && window.matchMedia("(prefers-color-scheme: dark)").matches);

  return <div className={`profile-redesign athlete-page ${isDark ? "athlete-dark" : ""}`}>
    <div className="athlete-shell">
      <header className="athlete-topbar">
        <button className="athlete-icon-button" aria-label="Back" onClick={() => previewRoute("/", "Home")}><ArrowLeft size={20} /></button>
        <h1>My profile</h1>
        <div className="athlete-top-actions">
          {destinationButton("/notifications", "Notifications", <><Bell size={20} /><span className="athlete-notification-dot">{fixture.unreadCount}</span></>, "athlete-icon-button")}
          <button className="athlete-icon-button" aria-label="Settings" onClick={() => setModal("settings")}><Settings size={20} /></button>
        </div>
      </header>

      <main className="athlete-content">
        <section className="athlete-hero" aria-label="Athlete identity">
          <div className="athlete-hero-top">
            <button className="athlete-avatar-button" aria-label="Edit avatar" onClick={openEdit}><Avatar id={profile.avatarId} image={profile.image} /><span className="athlete-avatar-edit"><Camera size={12} /></span></button>
            <div className="athlete-identity"><span className="athlete-eyebrow">Athlete profile</span><h2>{profile.firstName} {profile.lastName}</h2><p className="athlete-member">{profile.city.split(",")[0]} · Member since Mar 2025</p></div>
            <button className="athlete-edit-link" onClick={openEdit}>Edit</button>
          </div>
          <div className="athlete-hero-rule" />
          <div className="athlete-streak">
            <span className="athlete-streak-icon"><Flame size={25} strokeWidth={1.9} /></span>
            <div className="athlete-streak-copy"><strong>{fixture.stats.currentStreak} day streak</strong><span>Showing up is the win. Keep it going.</span></div>
            <span className="athlete-streak-tag">IN MOTION</span>
          </div>
        </section>

        <section className="athlete-section">
          <div className="athlete-section-heading"><div><h3>Your numbers</h3><p>Recorded totals · period not provided in preview</p></div></div>
          <div className="athlete-panel athlete-metrics">
            {[
              { value: fixture.dashboard.calories.toLocaleString(), label: "Calories · kcal", icon: Flame, path: "/daily-chart?metric=calories" },
              { value: fixture.dashboard.steps.toLocaleString(), label: "Steps", icon: Footprints, path: "/daily-chart?metric=steps" },
              { value: String(fixture.dashboard.workouts), label: "Workout days", icon: Dumbbell, path: "/track" },
            ].map(({ value, label, icon: Icon, path }) => destinationButton(path, label, <><span className="athlete-metric-icon"><Icon size={15} /></span><strong>{value}</strong><span className="athlete-metric-label">{label}</span></>, "athlete-metric", label))}
          </div>
        </section>

        <section className="athlete-section">
          <div className="athlete-section-heading"><div><h3>Today, in progress</h3><p>Three small goals, one stronger day</p></div></div>
          <div className="athlete-panel athlete-goals">
            <div className="athlete-goals-title"><strong>Today's goals</strong><span className="athlete-status">{fixture.goals.activityDescription}</span></div>
            <div className="athlete-goal-list">{goals.map((goal) => <div className="athlete-goal" key={goal.label}>
              <div className="athlete-goal-label"><span>{goal.label}</span><strong>{goal.current.toLocaleString()} <em>/ {goal.target.toLocaleString()} {goal.unit}</em></strong></div>
              <div className="athlete-progress" role="progressbar" aria-label={`${goal.label} goal`} aria-valuenow={goal.current} aria-valuemax={goal.target} aria-valuemin={0}><span style={{ width: `${Math.min(100, goal.current / goal.target * 100)}%` }} /></div>
            </div>)}</div>
          </div>
        </section>

        <section className="athlete-section">
          <div className="athlete-section-heading"><div><h3>Where you stand</h3><p>Among the people moving with you</p></div>{destinationButton("/leaderboard", "Leaderboard", <>Leaderboard <ChevronRight size={14} /></>, "athlete-text-link")}</div>
          <div className="athlete-inline-grid">
            <div className="athlete-panel athlete-rank-panel">
              <span className="athlete-rank-overline">Community ranking</span>
              <div className="athlete-rank-head"><div><strong>#{scope.rank}</strong><span> / {scope.total.toLocaleString()} active users</span></div><button className="athlete-rank-selector" onClick={() => setScopeIndex((current) => (current + 1) % fixture.scopes.length)} aria-label={`Ranking scope: ${scope.name}. Tap to change.`}><MapPin size={14} />{scope.name}<ChevronDown size={13} /></button></div>
              <div className="athlete-rank-foot"><span>Tap location to compare other regions</span>{scope.name === "Global" && <span>Top {fixture.dashboard.percentile}%</span>}</div>
            </div>
            <div className="athlete-panel athlete-team-list">
              {fixture.teams.map((team) => destinationButton(`/teams/${team.id}`, team.name, <><span className="athlete-row-icon">{team.name[0]}</span><span className="athlete-row-main"><strong>{team.name}</strong><small>Team standing · this month · {team.memberCount} members</small></span><span className="athlete-row-end">{ordinal(team.rank)}</span><ChevronRight size={16} /></>, "athlete-row", team.id))}
            </div>
          </div>
        </section>

        <section className="athlete-section">
          <div className="athlete-section-heading"><div><h3>Keep moving</h3><p>Your shortcuts to the next session</p></div></div>
          <div className="athlete-actions">
            {destinationButton("/track", "Full tracker", <><Activity size={18} /> Log activity</>, "athlete-action primary")}
            {destinationButton("/health-data", "Devices and health data", <><HeartPulse size={18} /> Devices & data</>, "athlete-action")}
          </div>
        </section>

        <section className="athlete-section">
          <div className="athlete-section-heading"><div><h3>Your month</h3><p>Calories recorded by week this month</p></div></div>
          <div className="athlete-panel athlete-chart">
            <div className="athlete-chart-header"><strong>This month's calories</strong><span>kcal</span></div>
            <div className="athlete-chart-bars">{fixture.chart.map((week) => <div className="athlete-chart-column" key={week.date}><b>{week.calories.toLocaleString()}</b><i style={{ height: `${week.calories / 3650 * 80}%` }} /></div>)}</div>
            <div className="athlete-chart-dates">{fixture.chart.map((week) => <span key={week.date}>{week.date}</span>)}</div>
          </div>
        </section>

        <section className="athlete-section">
          <div className="athlete-section-heading"><div><h3>Friendly competition</h3><p>Challenges with people you know</p></div>{destinationButton("/challenges", "Challenges", <>View all <ChevronRight size={14} /></>, "athlete-text-link")}</div>
          <div className="athlete-panel athlete-challenge-list">
            {fixture.challenges.map((challenge) => destinationButton("/challenges", `Challenge with ${challenge.opponent}`, <><span className="athlete-row-icon">{challenge.metric === "steps" ? <Footprints size={18} /> : <Flame size={18} />}</span><span className="athlete-row-main"><strong>vs {challenge.opponent}</strong><small>{challenge.durationDays}-day {challenge.metric} · {challenge.status}</small></span><span className="athlete-row-end">{challenge.status === "active" ? `${challenge.myScore.toLocaleString()} – ${challenge.opponentScore.toLocaleString()}` : "Respond"}</span><ChevronRight size={16} /></>, "athlete-row", challenge.id))}
          </div>
        </section>

        <section className="athlete-section">
          <div className="athlete-panel athlete-coach">
            <button className="athlete-coach-toggle" aria-expanded={coachOpen} onClick={() => setCoachOpen(!coachOpen)}><span className="athlete-coach-icon"><Flame size={19} /></span><span><strong>A note from Faya</strong><small>{fixture.coach.greeting}</small></span>{coachOpen ? <ChevronUp size={17} /> : <ChevronDown size={17} />}</button>
            {coachOpen && <div className="athlete-coach-body"><strong>Today's workout · {fixture.coach.duration}</strong><p>{fixture.coach.workout} — a steady session to build endurance.</p><strong>Nutrition tip</strong><p>{fixture.coach.nutrition}</p><button className="athlete-coach-refresh" onClick={() => showToast("Suggestions are fixture-based in this preview. No new advice was requested.")}><RefreshCw size={13} /> Refresh suggestion</button></div>}
          </div>
        </section>
        <p className="athlete-preview-note">Design preview · actions and changes stay on this screen</p>
      </main>
    </div>

    <nav className="athlete-bottom-nav" aria-label="Main navigation"><div className="athlete-nav-inner">
      {destinationButton("/", "Home", <><Home size={20} />Home</>, "athlete-nav-item")}
      {destinationButton("/leaderboard", "Leaderboard", <><Trophy size={20} />Leaderboard</>, "athlete-nav-item")}
      <div><button className="athlete-log" aria-label="Log activity" onClick={() => setModal("log")}><Plus size={25} /></button><div className="athlete-log-label">Log</div></div>
      {destinationButton("/teams", "Teams", <><Users size={20} />Teams</>, "athlete-nav-item")}
      {destinationButton("/profile", "Profile", <><User size={20} strokeWidth={2.5} />Profile</>, "athlete-nav-item active")}
    </div></nav>
    {toast && <div className="athlete-toast" role="status">{toast}</div>}

    {modal === "edit" && <ModalFrame title="Edit profile" close={() => setModal(null)} footer={<><button onClick={() => setModal(null)}>Cancel</button><button onClick={saveDraft}>Save preview</button></>}>
      <p className="athlete-settings-description">Changes here are local to this design preview.</p>
      <label className="athlete-field">First name<input value={draft.firstName} onChange={(event) => setDraft({ ...draft, firstName: event.target.value })} /></label>
      <label className="athlete-field">Last name<input value={draft.lastName} onChange={(event) => setDraft({ ...draft, lastName: event.target.value })} /></label>
      <label className="athlete-field">Email<input value={fixture.user.email} readOnly /><small>Email cannot be changed here.</small></label>
      <div className="athlete-avatar-preview"><Avatar id={draft.avatarId} image={draft.image} style={{ width: 75, height: 75 }} /></div>
      <div className="athlete-upload-actions"><button onClick={() => uploadRef.current?.click()}><Upload size={13} /> Upload</button><button onClick={() => cameraRef.current?.click()}><Camera size={13} /> Take photo</button><button onClick={() => avatarGridRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })}>Choose avatar</button></div>
      <input hidden ref={uploadRef} type="file" accept="image/*" onChange={onFile} /><input hidden ref={cameraRef} type="file" accept="image/*" capture="user" onChange={onFile} />
      <div className="athlete-settings-label" ref={avatarGridRef}>Choose your avatar</div>
      <div className="athlete-avatar-grid">{fitnessAvatars.map((avatar) => <button key={avatar.id} type="button" aria-label={`Choose ${avatar.id} avatar`} aria-pressed={!draft.image && draft.avatarId === avatar.id} className={`athlete-avatar-choice ${!draft.image && draft.avatarId === avatar.id ? "chosen" : ""}`} onClick={() => setDraft({ ...draft, avatarId: avatar.id, image: null })} style={{ backgroundImage: `url(${sprite})`, backgroundSize: "500%", backgroundPosition: `${avatar.col * 25}% ${avatar.row * 25}%` }} />)}</div>
      <label className="athlete-field">Bio<textarea placeholder="Tell people about your fitness journey" value={draft.bio} onChange={(event) => setDraft({ ...draft, bio: event.target.value })} /></label>
      <label className="athlete-field">City<input value={draft.city} onChange={(event) => setDraft({ ...draft, city: event.target.value })} /></label>
      <label className="athlete-field">BMR (Basal Metabolic Rate)<input type="number" min="500" max="5000" value={draft.bmr} onChange={(event) => setDraft({ ...draft, bmr: event.target.value })} /><small>Used by Android devices to calculate active calories from total calories burned. Typical range: 1,200–2,500 kcal.</small></label>
    </ModalFrame>}

    {modal === "settings" && <ModalFrame title="Settings" close={() => setModal(null)}>
      <div className="athlete-settings-label">Appearance</div><p className="athlete-settings-description">Choose how FayaFlex looks. System follows your phone's setting.</p>
      <div className="athlete-choice-group three">{(["light", "dark", "system"] as const).map((value) => <button key={value} className={`athlete-choice ${theme === value ? "selected" : ""}`} aria-pressed={theme === value} onClick={() => { setTheme(value); showToast("Appearance changed for this preview only."); }}>{value[0].toUpperCase() + value.slice(1)}</button>)}</div>
      <div className="athlete-settings-label">Route privacy</div><p className="athlete-settings-description">Controls how GPS routes appear on new auto-posted workouts. Existing posts are unchanged.</p>
      <div className="athlete-choice-group">{[{ value: "exact", label: "Show full route" }, { value: "fuzzed", label: "Hide start & end (recommended)" }, { value: "hidden", label: "Don't show route" }].map((choice) => <button key={choice.value} className={`athlete-choice ${privacy === choice.value ? "selected" : ""}`} aria-pressed={privacy === choice.value} onClick={() => { setPrivacy(choice.value); showToast("Route privacy changed for this preview only."); }}>{choice.label}</button>)}</div>
      <div className="athlete-settings-links">
        {[["How It Works", "/how-it-works"], ["Support", "/support"], ["Privacy Policy", "/privacy"], ["Notifications", "/notifications"]].map(([label, path]) => destinationButton(path, label, <>{label}<ChevronRight size={16} /></>, "", path))}
        <button className="danger" onClick={() => setModal("delete")}>Delete account <ChevronRight size={16} /></button>
        <button className="danger" onClick={() => setModal("logout")}>Log out <ChevronRight size={16} /></button>
      </div>
    </ModalFrame>}

    {modal === "logout" && <ModalFrame title="Log out?" close={() => setModal(null)} footer={<><button onClick={() => setModal("settings")}>Cancel</button><button className="danger" onClick={() => { setModal(null); showToast("Preview only. You are still signed in."); }}>Log out</button></>}><p className="athlete-modal-copy">You'll need to sign in again to access your account. This preview will not change your session.</p></ModalFrame>}
    {modal === "delete" && <ModalFrame title="Delete account" close={() => setModal(null)} footer={<><button onClick={() => setModal("settings")}>Cancel</button><button className="danger" onClick={() => previewRoute("/delete-account", "Account deletion")}>Continue</button></>}><p className="athlete-modal-copy">Account deletion has a separate confirmation flow in the live app. Nothing will be deleted in this preview.</p></ModalFrame>}
    {modal === "log" && <ModalFrame title="Log activity" close={() => setModal(null)} footer={<><button onClick={() => setModal(null)}>Close</button><button onClick={() => previewRoute("/track", "Full tracker")}>Open tracker</button></>}><p className="athlete-modal-copy">Manual activity logging happens in the full tracker. This preview does not save workouts or change your numbers.</p></ModalFrame>}
  </div>;
}

export default Athlete;