import { useEffect, useRef, useState } from "react";
import type { ChangeEvent, ReactNode } from "react";
import { Activity, Bell, CalendarDays, Camera, Check, ChevronDown, ChevronRight, ChevronUp, Dumbbell, Flame, Footprints, HeartPulse, Home, MapPin, Monitor, Moon, Pencil, Plus, RefreshCw, Settings2, Shield, Sun, Target, Trophy, Upload, User, Users, X } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { fitnessAvatars, profileFixture } from "./_shared/fixtures";
import "./_group.css";
import "./Essentials.css";

type Tab = "overview" | "community" | "account";
type Modal = "edit" | "logout" | "delete" | "log" | null;
type Profile = { firstName: string; lastName: string; avatarId: string; image: string | null; bio: string; city: string; bmr: string };
const fixture = profileFixture;
const initialProfile: Profile = {
  firstName: fixture.user.firstName, lastName: fixture.user.lastName, avatarId: fixture.user.avatarId,
  image: null, bio: "", city: "Boulder, Colorado, United States", bmr: String(fixture.user.bmr),
};
const sprite = `${import.meta.env.BASE_URL}avatars-sprite.webp`;
const ordinal = (value: number) => `${value}${value % 100 >= 11 && value % 100 <= 13 ? "th" : value % 10 === 1 ? "st" : value % 10 === 2 ? "nd" : value % 10 === 3 ? "rd" : "th"}`;

function Avatar({ profile, className = "" }: { profile: Profile; className?: string }) {
  const avatar = fitnessAvatars.find((a) => a.id === profile.avatarId) ?? fitnessAvatars[0];
  return <div role="img" aria-label={`${profile.firstName}'s avatar`} className={`pe-avatar ${className}`} style={profile.image
    ? { backgroundImage: `url("${profile.image}")`, backgroundSize: "cover", backgroundPosition: "center" }
    : { backgroundImage: `url("${sprite}")`, backgroundSize: "500%", backgroundPosition: `${avatar.col * 25}% ${avatar.row * 25}%` }} />;
}

export function Essentials() {
  const [tab, setTab] = useState<Tab>("overview");
  const [modal, setModal] = useState<Modal>(null);
  const [profile, setProfile] = useState<Profile>(initialProfile);
  const [draft, setDraft] = useState<Profile>(initialProfile);
  const [scopeIndex, setScopeIndex] = useState(0);
  const [chartOpen, setChartOpen] = useState(false);
  const [coachOpen, setCoachOpen] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark" | "system">("light");
  const [privacy, setPrivacy] = useState<string>(fixture.user.routePrivacyDefault);
  const [toast, setToast] = useState("");
  const uploadRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const avatarGridRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!toast) return;
    const timeout = window.setTimeout(() => setToast(""), 3800);
    return () => window.clearTimeout(timeout);
  }, [toast]);
  useEffect(() => {
    if (!modal) return;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") setModal(null); };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [modal]);

  const preview = (label: string) => setToast(`${label} opens in the live app. This preview stays on your profile.`);
  const openEdit = () => { setDraft({ ...profile }); setModal("edit"); };
  const saveProfile = () => {
    if (!draft.firstName.trim() || !draft.lastName.trim()) { setToast("First and last name are required."); return; }
    const bmr = Number(draft.bmr);
    if (draft.bmr && (!Number.isFinite(bmr) || bmr < 500 || bmr > 5000)) { setToast("BMR must be between 500 and 5,000 kcal."); return; }
    setProfile({ ...draft, firstName: draft.firstName.trim(), lastName: draft.lastName.trim() });
    setModal(null);
    setToast("Profile updated in this preview only. Nothing was saved to your account.");
  };
  const handleFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { setToast("Choose an image file for your avatar."); return; }
    const reader = new FileReader();
    reader.onload = () => setDraft((previous) => ({ ...previous, image: String(reader.result) }));
    reader.readAsDataURL(file);
    event.target.value = "";
  };
  const row = (icon: ReactNode, title: string, detail: string, action: () => void, trailing?: ReactNode, className = "") =>
    <button type="button" className={`pe-row ${className}`} onClick={action}>
      <span className="pe-row-icon">{icon}</span><span className="pe-row-copy"><span className="pe-row-title">{title}</span><span className="pe-row-detail">{detail}</span></span>{trailing ?? <ChevronRight size={17} />}
    </button>;
  const section = (title: string, subtitle: string, children: ReactNode, extra?: ReactNode) =>
    <section className="pe-section"><div className="pe-section-heading"><div><h2>{title}</h2><p>{subtitle}</p></div>{extra}</div>{children}</section>;
  const closeModal = () => setModal(null);

  return (
    <div className="profile-redesign profile-essentials">
      <header className="pe-topbar"><div className="pe-shell" style={{ display: "flex", alignItems: "center", justifyContent: "space-between", width: "100%" }}>
        <span className="pe-brand">faya<span>flex</span><span style={{ color: "#a8b7ab", fontWeight: 400, margin: "0 9px" }}>/</span>profile</span>
        <div className="pe-top-actions">
          <button className="pe-icon-button" aria-label={`Notifications, ${fixture.unreadCount} unread`} onClick={() => preview("Notifications")}><Bell size={20} /><span className="pe-dot">{fixture.unreadCount}</span></button>
          <button className="pe-icon-button" aria-label="Open account settings" onClick={() => setTab("account")}><Settings2 size={20} /></button>
        </div>
      </div></header>

      <main className="pe-shell pe-page">
        <div className="pe-identity">
          <Avatar profile={profile} />
          <div className="pe-identity-copy"><p className="pe-eyebrow">Your profile</p><h1>{profile.firstName} {profile.lastName}</h1><p className="pe-subtitle">Member since Mar 2025</p></div>
          <button className="pe-edit" onClick={openEdit}><Pencil size={14} /> Edit</button>
        </div>
        <div className="pe-streak"><Flame size={19} fill="currentColor" /><strong>{fixture.stats.currentStreak}-day streak</strong><span>Keep your momentum going.</span></div>

        <div className="pe-tabs" role="tablist" aria-label="Profile sections">
          {(["overview", "community", "account"] as const).map((item) => <button key={item} role="tab" id={`pe-tab-${item}`} aria-controls={`pe-panel-${item}`} aria-selected={tab === item} onClick={() => setTab(item)}>{item === "overview" ? "Overview" : item === "community" ? "Community" : "Account"}</button>)}
        </div>

        <div className="pe-content" role="tabpanel" id={`pe-panel-${tab}`} aria-labelledby={`pe-tab-${tab}`} key={tab}>
          {tab === "overview" && <>
            {section("Today's goals", "Your progress so far", <div className="pe-card pe-goal-list">
              {[
                { name: "Calories", current: fixture.goals.calories.current, target: fixture.goals.calories.target, Icon: Flame, unit: "kcal" },
                { name: "Steps", current: fixture.goals.steps.current, target: fixture.goals.steps.target, Icon: Footprints, unit: "steps" },
                { name: "Workout", current: fixture.goals.workout.current, target: fixture.goals.workout.target, Icon: Dumbbell, unit: "session" },
              ].map(({ name, current, target, Icon, unit }) => <div className="pe-goal" key={name}><span className="pe-goal-icon"><Icon size={18} /></span><div className="pe-goal-main"><div className="pe-goal-top"><strong>{name}</strong><span>{current.toLocaleString()} / {target.toLocaleString()} {unit}</span></div><div className="pe-progress" role="progressbar" aria-label={`${name} goal`} aria-valuemin={0} aria-valuemax={target} aria-valuenow={current}><span style={{ width: `${Math.min(100, current / target * 100)}%` }} /></div></div></div>)}
            </div>, <span className="pe-kicker">{fixture.goals.activityDescription}</span>)}

            {section("Activity at a glance", "Profile totals", <>
              <div className="pe-card pe-stat-grid">
                <button className="pe-stat" onClick={() => preview("Calories chart")}><Flame size={18} /><strong>{fixture.dashboard.calories.toLocaleString()}</strong><small>Total calories · kcal</small></button>
                <button className="pe-stat" onClick={() => preview("Steps chart")}><Footprints size={18} /><strong>{fixture.dashboard.steps.toLocaleString()}</strong><small>Total steps</small></button>
                <button className="pe-stat" onClick={() => preview("Workout tracker")}><Dumbbell size={18} /><strong>{fixture.dashboard.workouts}</strong><small>Workout days</small></button>
              </div>
              <p className="pe-note">These are the profile's existing activity totals. A date range is not provided for these figures.</p>
              <div style={{ marginTop: 15 }}>
                <button className="pe-chart-toggle" aria-expanded={chartOpen} onClick={() => setChartOpen(!chartOpen)}><span>This month's calories · weekly breakdown</span>{chartOpen ? <ChevronUp size={18} /> : <ChevronDown size={18} />}</button>
                {chartOpen && <div className="pe-card pe-chart"><p className="pe-chart-legend">Calories logged each week</p><ResponsiveContainer width="100%" height={210}><BarChart data={[...fixture.chart]} margin={{ top: 8, right: 5, left: -18, bottom: 2 }}><CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e3e9e1" /><XAxis dataKey="date" tick={{ fill: "#63736a", fontSize: 10 }} axisLine={false} tickLine={false} /><Tooltip contentStyle={{ background: "#fffefa", border: "1px solid #dde6dc", borderRadius: 9, fontFamily: "Inter, sans-serif", fontSize: 11 }} /><Bar dataKey="calories" fill="#187540" radius={[4, 4, 0, 0]} /></BarChart></ResponsiveContainer></div>}
              </div>
            </>)}

            {section("Tracking", "Your activity and connected data", <div className="pe-card">
              {row(<Activity size={18} />, "Log activity", "Open your full tracker", () => preview("Full tracker"))}
              {row(<HeartPulse size={18} />, "Health data & devices", "Sync and connect", () => preview("Health data"))}
            </div>)}

            {section("A little guidance", "From Faya, your fitness coach", <div className="pe-card pe-coach">
              <div className="pe-coach-top"><span className="pe-coach-symbol"><Flame size={18} /></span><div><h3>{fixture.coach.greeting}</h3><p>Today's idea: {fixture.coach.workout} · {fixture.coach.duration}</p></div></div>
              {coachOpen && <div className="pe-coach-extra"><strong>Today's workout</strong><p>A steady session to build endurance. {fixture.coach.duration} · Medium intensity</p><strong>Nutrition tip</strong><p>{fixture.coach.nutrition}</p></div>}
              <div className="pe-coach-actions"><button className="pe-text-action" onClick={() => setCoachOpen(!coachOpen)} aria-expanded={coachOpen}>{coachOpen ? "Show less" : "See suggestion"}</button><button className="pe-text-action" onClick={() => setToast("This preview uses the same sample suggestion. No coach request was made.")}><RefreshCw size={12} style={{ display: "inline", marginRight: 5 }} />Refresh</button></div>
            </div>)}
          </>}

          {tab === "community" && <>
            <div className="pe-community-lead"><p>Better together</p><strong>Your people, your pace.</strong><span>See where you stand and keep up with your teams.</span></div>
            {section("Leaderboard", "Choose a ranking area", <>
              <div className="pe-scope-controls" aria-label="Leaderboard area">{fixture.scopes.map((scope, index) => <button key={scope.name} aria-pressed={scopeIndex === index} onClick={() => setScopeIndex(index)}>{scope.name}</button>)}</div>
              <div className="pe-card">{row(<Trophy size={18} />, `${fixture.scopes[scopeIndex].name} ranking`, `Out of ${fixture.scopes[scopeIndex].total.toLocaleString()} active users${fixture.scopes[scopeIndex].name === "Global" ? ` · Top ${fixture.dashboard.percentile}%` : ""}`, () => preview("Leaderboard"), <span className="pe-rank-value">#{fixture.scopes[scopeIndex].rank}</span>)}</div>
            </>)}
            {section("My teams", "This month's team standing", <div className="pe-card">{fixture.teams.map((team) =>
              <div key={team.id}>{row(<Users size={18} />, team.name, `${ordinal(team.rank)} of ${team.memberCount} members this month`, () => preview(`${team.name} team`), <><span className="pe-rank-value">#{team.rank}</span><ChevronRight size={16} /></>)}</div>
            )}</div>)}
            {section("My challenges", "Friendly competition", <div className="pe-card">{fixture.challenges.length ? fixture.challenges.map((challenge) => <div key={challenge.id}>{row(<Target size={18} />, `vs ${challenge.opponent}`, challenge.status === "active" ? `${challenge.durationDays}-day ${challenge.metric} · ${challenge.myScore.toLocaleString()} – ${challenge.opponentScore.toLocaleString()}` : `${challenge.durationDays}-day ${challenge.metric} · Pending response`, () => preview("Challenges"), <><span className="pe-kicker">{challenge.status === "pending" ? "Respond" : "Active"}</span><ChevronRight size={16} /></>)}</div>) : <p className="pe-note" style={{ padding: 18 }}>No challenges yet. Visit Challenges to find a friendly matchup.</p>}</div>, <button className="pe-text-action" onClick={() => preview("All challenges")}>View all</button>)}
          </>}

          {tab === "account" && <>
            {section("Personal details", "Manage the information on your profile", <div className="pe-card">
              {row(<User size={18} />, "Edit profile", "Photo, name, bio, city and BMR", openEdit)}
              {row(<MapPin size={18} />, "Location", profile.city || "No location entered", openEdit)}
              {row(<CalendarDays size={18} />, "Membership", "Member since Mar 2025", openEdit)}
            </div>)}
            <section className="pe-setting-block"><h2>Appearance</h2><p>Choose how FayaFlex looks. System follows your device setting.</p><div className="pe-options">
              {([{ value: "light", label: "Light", Icon: Sun }, { value: "dark", label: "Dark", Icon: Moon }, { value: "system", label: "System", Icon: Monitor }] as const).map(({ value, label, Icon }) => <button key={value} aria-pressed={theme === value} onClick={() => { setTheme(value); setToast(`Appearance set to ${label.toLowerCase()} for this preview only.`); }}><Icon size={15} />{label}{theme === value && <Check size={13} />}</button>)}
            </div></section>
            <section className="pe-setting-block"><h2>Route privacy</h2><p>Controls GPS routes on auto-posted workouts. Changes only apply to new posts in the live app.</p><div className="pe-options">
              {[{ value: "exact", label: "Show full route" }, { value: "fuzzed", label: "Hide start & end" }, { value: "hidden", label: "Don't show route" }].map(({ value, label }) => <button key={value} aria-pressed={privacy === value} onClick={() => { setPrivacy(value); setToast("Route privacy changed in this preview only. No account setting was saved."); }}>{privacy === value && <Check size={14} />}{label}</button>)}
            </div></section>
            {section("Help & preferences", "Find answers and manage your account", <div className="pe-card">
              {row(<Activity size={18} />, "How it works", "Get to know FayaFlex", () => preview("How It Works"))}
              {row(<Bell size={18} />, "Notifications", `${fixture.unreadCount} unread`, () => preview("Notifications"))}
              {row(<HeartPulse size={18} />, "Support", "We're here to help", () => preview("Support"))}
              {row(<Shield size={18} />, "Privacy policy", "How your information is handled", () => preview("Privacy Policy"))}
            </div>)}
            {section("Account actions", "", <div className="pe-card">
              {row(<User size={18} />, "Log out", "Sign out of your account", () => setModal("logout"))}
              {row(<X size={18} />, "Delete account", "Permanently remove your account", () => setModal("delete"), undefined, "pe-danger")}
            </div>)}
          </>}
        </div>
      </main>

      <nav className="pe-nav" aria-label="Main navigation"><div className="pe-nav-inner">
        <button onClick={() => preview("Home")}><Home size={21} />Home</button>
        <button onClick={() => preview("Leaderboard")}><Trophy size={21} />Leaderboard</button>
        <button className="pe-nav-log" onClick={() => setModal("log")}><Plus size={23} />Log</button>
        <button onClick={() => preview("Teams")}><Users size={21} />Teams</button>
        <button aria-current="page" onClick={() => { setTab("overview"); window.scrollTo({ top: 0, behavior: "smooth" }); }}><User size={21} />Profile</button>
      </div></nav>
      {toast && <div className="pe-toast" role="status">{toast}</div>}

      {modal && <div className="pe-overlay" onMouseDown={(event) => { if (event.target === event.currentTarget) closeModal(); }}><div className="pe-modal" role="dialog" aria-modal="true" aria-labelledby="pe-dialog-title">
        <div className="pe-modal-header"><h2 id="pe-dialog-title">{modal === "edit" ? "Edit profile" : modal === "log" ? "Log activity" : modal === "logout" ? "Log out?" : "Delete account?"}</h2><button className="pe-icon-button" aria-label="Close dialog" onClick={closeModal}><X size={20} /></button></div>
        {modal === "edit" ? <>
          <div className="pe-modal-body">
            <p>Make this profile your own. Changes here are only visible in this preview.</p>
            <div className="pe-avatar-preview"><Avatar profile={draft} /><div><strong style={{ display: "block", fontSize: 13, marginBottom: 7 }}>Profile photo</strong><button className="pe-text-action" onClick={() => uploadRef.current?.click()}><Upload size={14} style={{ display: "inline", marginRight: 5 }} />Upload</button>{" · "}<button className="pe-text-action" onClick={() => cameraRef.current?.click()}><Camera size={14} style={{ display: "inline", marginRight: 5 }} />Take photo</button></div></div>
            <input aria-label="Upload profile image" type="file" accept="image/*" ref={uploadRef} onChange={handleFile} style={{ display: "none" }} /><input aria-label="Take profile photo" type="file" accept="image/*" capture="user" ref={cameraRef} onChange={handleFile} style={{ display: "none" }} />
            <button className="pe-text-action" onClick={() => avatarGridRef.current?.scrollIntoView({ block: "nearest", behavior: "smooth" })}>Choose an avatar</button>
            <div ref={avatarGridRef} className="pe-avatar-grid" aria-label="Choose an avatar">{fitnessAvatars.map((avatar) => <button key={avatar.id} type="button" aria-label={`${avatar.id.replaceAll("-", " ")} avatar`} aria-pressed={!draft.image && draft.avatarId === avatar.id} onClick={() => setDraft({ ...draft, avatarId: avatar.id, image: null })} style={{ backgroundImage: `url("${sprite}")`, backgroundSize: "500%", backgroundPosition: `${avatar.col * 25}% ${avatar.row * 25}%` }} />)}</div>
            <label className="pe-field">First name<input value={draft.firstName} onChange={(e) => setDraft({ ...draft, firstName: e.target.value })} /></label>
            <label className="pe-field">Last name<input value={draft.lastName} onChange={(e) => setDraft({ ...draft, lastName: e.target.value })} /></label>
            <label className="pe-field">Email<input value={fixture.user.email} readOnly /><small>Email can't be changed here.</small></label>
            <label className="pe-field">Bio<textarea rows={3} placeholder="Tell us about your fitness journey..." value={draft.bio} onChange={(e) => setDraft({ ...draft, bio: e.target.value })} /></label>
            <label className="pe-field">City<input value={draft.city} placeholder="Search for a city" onChange={(e) => setDraft({ ...draft, city: e.target.value })} /></label>
            <label className="pe-field">BMR (basal metabolic rate)<input type="number" min={500} max={5000} value={draft.bmr} onChange={(e) => setDraft({ ...draft, bmr: e.target.value })} /><small>Used by Android devices to calculate active calories from total calories burned. Typical range: 1,200–2,500 kcal.</small></label>
          </div><div className="pe-modal-actions"><button className="pe-outline" onClick={closeModal}>Cancel</button><button className="pe-primary" onClick={saveProfile}>Save preview</button></div>
        </> : <><div className="pe-modal-body"><p>{modal === "log" ? "Manual logging is available in the live app. This preview does not save activity." : modal === "logout" ? "Are you sure you want to log out? You'll need to sign in again to access your account. This preview will not end your session." : "Account deletion requires confirmation in the live app. Nothing will be deleted from this preview."}</p></div>
          <div className="pe-modal-actions"><button className="pe-outline" onClick={closeModal}>Cancel</button><button className={`pe-primary ${modal === "log" ? "" : "pe-destructive"}`} onClick={() => { const action = modal === "log" ? "Full tracker" : modal === "logout" ? "Log out" : "Delete account"; closeModal(); preview(action); }}>{modal === "log" ? "Open tracker" : modal === "logout" ? "Log out (preview)" : "Continue (preview)"}</button></div></>}
      </div></div>}
    </div>
  );
}

export default Essentials;