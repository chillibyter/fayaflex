import { useEffect, useRef, useState } from "react";
import {
  Activity, ArrowLeft, Bell, Camera, Check, ChevronDown, ChevronRight, ChevronUp,
  Clock, Dumbbell, Flame, Footprints, Globe, Heart, Home, MapPin, Monitor, Moon,
  Plus, RefreshCw, Settings, Sparkles, Sun, Target, Trophy, Upload, User, Users,
  X, Zap,
} from "lucide-react";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle } from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis } from "recharts";
import { profileFixture, fitnessAvatars } from "./_shared/fixtures";
import flameIcon from "../teams-cards/_shared/icons-3d/flame.webp";
import sneakerIcon from "../teams-cards/_shared/icons-3d/sneaker.webp";
import dumbbellIcon from "../teams-cards/_shared/icons-3d/dumbbell.webp";
import streakIcon from "../teams-cards/_shared/icons-3d/fire_streak.webp";
import "./_group.css";

const iconImages = { flame: flameIcon, sneaker: sneakerIcon, dumbbell: dumbbellIcon, "fire-streak": streakIcon };
function Icon3D({ name, size = 36, className = "" }: { name: keyof typeof iconImages; size?: number; className?: string }) {
  return <img src={iconImages[name]} alt={name} width={size} height={size} className={`object-contain pointer-events-none select-none ${className}`} style={{ width: size, height: size }} />;
}
const sprite = `${import.meta.env.BASE_URL}avatars-sprite.webp`;
function AvatarSprite({ id, className = "" }: { id: string; className?: string }) {
  const avatar = fitnessAvatars.find((item) => item.id === id) || fitnessAvatars[0];
  return <div className={`rounded-full bg-white ${className}`} style={{ backgroundImage: `url(${sprite})`, backgroundSize: "500%", backgroundPosition: `${avatar.col * 25}% ${avatar.row * 25}%` }} />;
}

/* Navigation, authentication, upload, coach refresh and persistence stop at this sandbox boundary.
   Links retain their actual destination as data attributes but never leave the preview. */
export function Current() {
  const fixture = profileFixture;
  const [scopeIndex, setScopeIndex] = useState(0);
  const [teamIndex, setTeamIndex] = useState(0);
  const [editOpen, setEditOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [logoutOpen, setLogoutOpen] = useState(false);
  const [logOpen, setLogOpen] = useState(false);
  const [coachExpanded, setCoachExpanded] = useState(false);
  const [theme, setTheme] = useState<"light" | "dark" | "system">("light");
  const [privacy, setPrivacy] = useState<string>(fixture.user.routePrivacyDefault);
  const [firstName, setFirstName] = useState<string>(fixture.user.firstName);
  const [lastName, setLastName] = useState<string>(fixture.user.lastName);
  const [avatarId, setAvatarId] = useState<string>(fixture.user.avatarId);
  const [previewImage, setPreviewImage] = useState<string | null>(null);
  const [bmr, setBmr] = useState<number | null>(fixture.user.bmr);
  const [city, setCity] = useState("Boulder, Colorado, United States");
  const uploadRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const scope = fixture.scopes[scopeIndex];
  const team = fixture.teams[teamIndex];

  useEffect(() => {
    const id = window.setInterval(() => setScopeIndex((i) => (i + 1) % fixture.scopes.length), 5000);
    return () => window.clearInterval(id);
  }, []);
  useEffect(() => {
    const id = window.setInterval(() => setTeamIndex((i) => (i + 1) % fixture.teams.length), 5000);
    return () => window.clearInterval(id);
  }, []);
  const openEdit = () => {
    setFirstName(fixture.user.firstName);
    setLastName(fixture.user.lastName);
    setAvatarId(fixture.user.avatarId);
    setBmr(fixture.user.bmr);
    setEditOpen(true);
  };
  const handleFile = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) { window.alert("Please select an image file"); return; }
    const reader = new FileReader();
    reader.onload = () => setPreviewImage(reader.result as string);
    reader.readAsDataURL(file); // Local preview only; never uploaded.
  };
  const link = (href: string, children: React.ReactNode, className = "", key = href) =>
    <a key={key} href={href} data-destination={href} className={className} onClick={(event) => event.preventDefault()}>{children}</a>;
  const ordinal = (value: number) => value + (value % 10 === 1 && value % 100 !== 11 ? "st" : value % 10 === 2 && value % 100 !== 12 ? "nd" : value % 10 === 3 && value % 100 !== 13 ? "rd" : "th");
  const navItems = [{ path: "/", label: "Home", icon: Home }, { path: "/leaderboard", label: "Leaderboard", icon: Trophy },
    { path: "/teams", label: "Teams", icon: Users }, { path: "/profile", label: "Profile", icon: User }];

  return (
    <div className={`profile-redesign min-h-screen bg-background text-foreground ${theme === "dark" ? "dark" : ""}`} style={{ paddingBottom: 88 }}>
      {/* Header copied from client/src/pages/Profile.tsx; source stats are replaced with fictional fixture values. */}
      <div className="relative px-4 pt-4 pb-16 text-white" style={{ background: "linear-gradient(135deg, #10B981 0%, #059669 100%)" }}>
        <button onClick={() => {}} aria-label="Back" className="absolute top-3 left-3 p-3 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/20 hover:bg-white/30 transition-colors"><ArrowLeft className="h-5 w-5" /></button>
        <div className="absolute top-3 right-3 flex items-center gap-2">
          {link("/notifications", <><Bell className="h-5 w-5" /><span className="absolute top-1 right-1 min-w-[18px] h-[18px] px-1 rounded-full bg-destructive text-destructive-foreground text-[10px] font-bold flex items-center justify-center leading-none">{fixture.unreadCount}</span></>, "relative p-3 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/20 hover:bg-white/30 transition-colors")}
          <button onClick={() => setSettingsOpen(true)} aria-label="Settings" className="p-3 min-w-[44px] min-h-[44px] flex items-center justify-center rounded-full bg-white/20 hover:bg-white/30 transition-colors"><Settings className="h-5 w-5" /></button>
        </div>
        <div className="flex flex-col items-center">
          <button onClick={openEdit} aria-label="Edit profile photo" className="relative cursor-pointer group">
            <AvatarSprite id={avatarId} className="h-24 w-24 border-4 border-white/30 group-hover:border-white/50 transition-colors" />
            <div className="absolute -bottom-1 -right-1 p-2 min-w-[32px] min-h-[32px] flex items-center justify-center rounded-full bg-white text-gray-700 shadow-md group-hover:bg-gray-100 transition-colors"><User className="h-4 w-4" /></div>
          </button>
          <h2 className="text-2xl font-bold mt-4">{fixture.user.firstName} {fixture.user.lastName}</h2>
          <p className="text-white/80 text-sm">Member since Mar 2025</p>
          <div className="flex items-center gap-2 mt-3 pl-2 pr-4 py-1 bg-black/20 rounded-full"><Icon3D name="fire-streak" size={32} /><span className="font-semibold">{fixture.stats.currentStreak} Day Streak</span></div>
        </div>
      </div>

      <div className="px-4 mt-4">
        <div className="mb-6 space-y-3">
          <div className="grid grid-cols-3 gap-3">
            {([
              { href: "/daily-chart?metric=calories", icon: "flame", label: "Total Calories", value: fixture.dashboard.calories.toLocaleString(), unit: "kcal" },
              { href: "/daily-chart?metric=steps", icon: "sneaker", label: "Total Steps", value: fixture.dashboard.steps.toLocaleString(), unit: "steps" },
              { href: "/track", icon: "dumbbell", label: "Workout Days", value: fixture.dashboard.workouts, unit: "days" },
            ] as const).map((stat) => link(stat.href,
              <div className="bg-card text-card-foreground rounded-xl p-3 text-center cursor-pointer hover-elevate shadow-sm border">
                <Icon3D name={stat.icon} size={36} className="mx-auto mb-1" />
                <p className="text-[11px] text-muted-foreground">{stat.label}</p><p className="text-xl font-bold">{stat.value}</p><p className="text-[10px] text-muted-foreground">{stat.unit}</p>
              </div>, "block"))}
          </div>
          {link("/leaderboard",
            <Card className="cursor-pointer hover-elevate border-primary/20 transition-all duration-500"><CardContent className="p-4"><div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="h-12 w-12 rounded-full bg-gradient-to-br from-yellow-400 to-orange-500 flex items-center justify-center shrink-0">{scope.name === "Global" ? <Globe className="h-6 w-6 text-white" /> : <MapPin className="h-6 w-6 text-white" />}</div>
                <div className="min-w-0"><h3 className="font-semibold flex items-center gap-2"><span className="truncate">{scope.name}</span><span className="text-xs text-muted-foreground">Ranking</span></h3><p className="text-sm text-muted-foreground">Out of {scope.total} active users</p>
                  <div className="flex gap-1 mt-1">{fixture.scopes.map((_, idx) => <div key={idx} className={`h-1 w-4 rounded-full transition-colors ${idx === scopeIndex ? "bg-primary" : "bg-muted"}`} />)}</div>
                </div>
              </div>
              <div className="text-right shrink-0"><p className="text-3xl font-bold text-primary transition-all duration-300">#{scope.rank}</p>{scope.name === "Global" && <Badge variant="secondary" className="mt-1">Top {fixture.dashboard.percentile}%</Badge>}</div>
            </div></CardContent></Card>)}
          {link(`/teams/${team.id}`,
            <Card className="cursor-pointer hover-elevate transition-all duration-500"><CardContent className="p-4"><div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0"><div className="h-12 w-12 rounded-full bg-gradient-to-br from-green-400 to-emerald-600 flex items-center justify-center shrink-0"><Users className="h-6 w-6 text-white" /></div>
                <div className="min-w-0"><p className="text-xs text-muted-foreground font-medium uppercase tracking-wide">Team Standing</p>
                  <p className="font-semibold leading-tight truncate">{ordinal(team.rank)} in <span className="text-primary">{team.name}</span></p><p className="text-xs text-muted-foreground">of {team.memberCount} members this month</p>
                  <div className="flex gap-1 mt-1">{fixture.teams.map((_, idx) => <div key={idx} className={`h-1 w-4 rounded-full transition-colors ${idx === teamIndex ? "bg-primary" : "bg-muted"}`} />)}</div>
                </div>
              </div><div className="flex items-center gap-2 shrink-0"><p className="text-3xl font-bold text-primary transition-all duration-300">#{team.rank}</p><ChevronRight className="h-5 w-5 text-muted-foreground" /></div>
            </div></CardContent></Card>)}
          <Card><CardHeader><CardTitle>This Month's Calories</CardTitle></CardHeader><CardContent><ResponsiveContainer width="100%" height={300}><BarChart data={[...fixture.chart]}>
            <CartesianGrid strokeDasharray="3 3" className="stroke-border" opacity={0.3} /><XAxis dataKey="date" className="text-xs" tick={{ fill: "hsl(var(--muted-foreground))" }} />
            <Tooltip contentStyle={{ backgroundColor: "hsl(var(--popover))", border: "1px solid hsl(var(--border))", borderRadius: "var(--radius)" }} />
            <Bar dataKey="calories" fill="hsl(var(--primary))" radius={[4, 4, 0, 0]} />
          </BarChart></ResponsiveContainer></CardContent></Card>
        </div>
        <div className="mb-6"><h3 className="text-base font-semibold mb-3 flex items-center gap-2"><Activity className="h-4 w-4 text-primary" />My Tracking</h3>
          <div className="grid grid-cols-2 gap-3">{[
            { href: "/track", icon: Flame, label: "Log activity", sub: "Full tracker" },
            { href: "/health-data", icon: Zap, label: "Devices", sub: "Sync & connect" },
          ].map(({ href, icon: Icon, label, sub }) => link(href, <Card className="hover-elevate cursor-pointer"><CardContent className="p-3 flex items-center gap-3"><div className="h-9 w-9 rounded-full bg-primary/10 flex items-center justify-center"><Icon className="h-4 w-4 text-primary" /></div><div><p className="text-sm font-semibold">{label}</p><p className="text-[11px] text-muted-foreground">{sub}</p></div></CardContent></Card>))}</div>
        </div>
        {/* AICoach and SmartGoals preserve the source's collapsed card visuals; remote suggestions and analytics are fixture-backed. */}
        <div className="mb-6"><Card className="overflow-hidden"><CardHeader className="pb-3 bg-gradient-to-r from-primary/10 to-primary/5 cursor-pointer" onClick={() => setCoachExpanded(!coachExpanded)}>
          <div className="flex items-center justify-between gap-2"><div className="flex items-center gap-2"><span className="h-6 w-6 rounded-full bg-orange-500 text-white flex items-center justify-center"><Flame className="h-4 w-4" /></span><CardTitle className="text-lg">Faya</CardTitle></div><div className="flex items-center gap-1"><Button variant="ghost" size="icon" className="h-8 w-8" onClick={(event) => event.stopPropagation()} aria-label="Refresh suggestions"><RefreshCw className="h-4 w-4" /></Button>{coachExpanded ? <ChevronUp className="h-4 w-4 text-muted-foreground" /> : <ChevronDown className="h-4 w-4 text-muted-foreground" />}</div></div>
          <p className="text-sm text-muted-foreground mt-1">{fixture.coach.greeting}</p>
          {!coachExpanded && <div className="flex items-center gap-3 mt-2 text-xs text-muted-foreground"><span className="flex items-center gap-1"><Dumbbell className="h-3 w-3 text-orange-500" />{fixture.coach.workout}</span><span className="flex items-center gap-1"><Clock className="h-3 w-3" />{fixture.coach.duration}</span><span className="text-primary text-xs">Tap to expand</span></div>}
        </CardHeader>{coachExpanded && <CardContent className="p-4 space-y-4"><div className="font-medium text-sm">Today's Workout</div><div className="rounded-lg bg-muted/50 p-3 text-sm"><strong>{fixture.coach.workout}</strong><p className="text-muted-foreground mt-1">A steady session to build endurance. {fixture.coach.duration} · Medium intensity</p></div><div className="text-sm"><strong>Nutrition Tip</strong><p className="text-muted-foreground">{fixture.coach.nutrition}</p></div></CardContent>}</Card></div>
        <div className="mb-6"><Card><CardHeader className="flex flex-row items-center justify-between gap-2 space-y-0 pb-2"><CardTitle className="flex items-center gap-2 text-lg"><Sparkles className="w-5 h-5 text-primary" />Today's Goals</CardTitle><Badge variant="secondary" className="text-xs" style={{ backgroundColor: "#f9731620", color: "#f97316" }}><Target className="w-3 h-3 mr-1" />{fixture.goals.activityDescription}</Badge></CardHeader>
          <CardContent><div className="grid grid-cols-3 gap-2">{[
            { label: "Calories", icon: Flame, ...fixture.goals.calories, color: "#f97316" },
            { label: "Steps", icon: Footprints, ...fixture.goals.steps, color: "#3b82f6" },
            { label: "Workout", icon: Dumbbell, ...fixture.goals.workout, color: "#a855f7" },
          ].map(({ label, icon: Icon, current, target, color }) => <div key={label} className="flex flex-col items-center text-center"><div className="relative h-[70px] w-[70px] rounded-full flex items-center justify-center" style={{ background: `conic-gradient(${color} ${Math.min(100, Math.round(current / target * 100))}%, hsl(var(--muted)) 0)` }}><div className="h-[48px] w-[48px] bg-card rounded-full flex items-center justify-center text-sm font-bold">{Math.min(100, Math.round(current / target * 100))}%</div></div><div className="mt-2"><div className="flex items-center justify-center gap-1"><Icon className="w-3.5 h-3.5" style={{ color }} /><span className="text-xs font-medium">{label}</span></div><p className="text-xs text-muted-foreground">{current.toLocaleString()}/{target.toLocaleString()}</p></div></div>)}</div></CardContent></Card></div>
        {fixture.challenges.length > 0 && <div className="mb-6"><div className="flex items-center justify-between mb-3"><h3 className="text-base font-semibold flex items-center gap-2"><Trophy className="h-4 w-4 text-orange-500" />My Challenges</h3>{link("/challenges", <Button variant="ghost" size="sm" className="text-xs">View All <ChevronRight className="h-3 w-3 ml-1" /></Button>)}</div><div className="space-y-2">{fixture.challenges.map((challenge) => link("/challenges", <Card className="hover-elevate cursor-pointer"><CardContent className="p-3"><div className="flex items-center justify-between"><div className="flex items-center gap-2"><div className={`h-8 w-8 rounded-full flex items-center justify-center ${challenge.metric === "calories" ? "bg-orange-100" : "bg-emerald-100"}`}>{challenge.metric === "calories" ? <Flame className="h-4 w-4 text-orange-500" /> : <Footprints className="h-4 w-4 text-emerald-500" />}</div><div><p className="text-sm font-medium">vs {challenge.opponent}</p><p className="text-xs text-muted-foreground capitalize">{challenge.status === "pending" ? "Pending" : `${challenge.durationDays} day ${challenge.metric}`}</p></div></div>{challenge.status === "active" ? <div className="text-sm font-semibold text-emerald-600">{challenge.myScore.toLocaleString()} - {challenge.opponentScore.toLocaleString()}</div> : <span className="text-xs bg-yellow-100 text-yellow-800 px-2 py-1 rounded-full">Respond</span>}</div></CardContent></Card>, "", challenge.id))}</div></div>}
        {fixture.teams.length > 0 && <div className="mb-6"><h3 className="text-base font-semibold mb-3">My Teams</h3><div className="flex gap-3 overflow-x-auto pb-2 -mx-4 px-4">{fixture.teams.map((item) => link(`/teams/${item.id}`, <div className="flex items-center gap-2 px-3 py-2 bg-card rounded-full border hover-elevate cursor-pointer min-w-fit"><div className="h-8 w-8 rounded-full bg-gradient-to-br from-primary to-chart-2 flex items-center justify-center"><span className="text-xs font-bold text-white">{item.name[0]}</span></div><span className="text-sm font-medium whitespace-nowrap">{item.name}</span></div>))}</div></div>}
      </div>

      {/* The real app mounts BottomNavigation in App.tsx, not within Profile. */}
      <nav className="fixed bottom-0 left-0 right-0 z-50 bg-background border-t border-border" style={{ paddingBottom: "env(safe-area-inset-bottom, 0px)", WebkitTapHighlightColor: "transparent" }}>
        <div className="relative flex items-center justify-around h-16 max-w-screen-lg mx-auto">
          {navItems.slice(0, 2).map(({ path, label, icon: Icon }) => link(path, <><Icon className={`h-6 w-6 ${path === "/profile" ? "stroke-[2.5px]" : ""}`} /><span className="text-xs font-medium">{label}</span></>, "flex flex-col items-center justify-center gap-1 px-3 py-2 min-w-[64px] text-muted-foreground cursor-pointer select-none"))}
          <div className="flex flex-col items-center justify-center min-w-[72px]"><button onClick={() => setLogOpen(true)} aria-label="Log activity" className="-mt-6 h-14 w-14 rounded-full bg-primary text-primary-foreground shadow-lg flex items-center justify-center"><Plus className="h-7 w-7 stroke-[2.5px]" /></button><span className="text-[10px] text-muted-foreground font-medium mt-0.5">Log</span></div>
          {navItems.slice(2).map(({ path, label, icon: Icon }) => link(path, <><Icon className={`h-6 w-6 ${path === "/profile" ? "stroke-[2.5px]" : ""}`} /><span className={`text-xs ${path === "/profile" ? "font-semibold" : "font-medium"}`}>{label}</span></>, `flex flex-col items-center justify-center gap-1 px-3 py-2 min-w-[64px] cursor-pointer select-none ${path === "/profile" ? "text-primary" : "text-muted-foreground"}`))}
        </div>
      </nav>

      <Dialog open={logOpen} onOpenChange={setLogOpen}><DialogContent><DialogHeader><DialogTitle>Log activity</DialogTitle></DialogHeader><p className="text-sm text-muted-foreground">Manual logging is available in the live app. This preview does not save activity.</p>{link("/track", <Button onClick={() => setLogOpen(false)}>Open full tracker</Button>)}</DialogContent></Dialog>
      <Dialog open={settingsOpen} onOpenChange={setSettingsOpen}><DialogContent className="profile-redesign max-h-[90vh] overflow-y-auto"><DialogHeader><DialogTitle>Settings</DialogTitle></DialogHeader><div className="space-y-1 py-2">
        {[["How It Works", "/how-it-works"], ["Support", "/support"], ["Privacy Policy", "/privacy"], ["Notifications", "/notifications"]].map(([label, href]) => link(href, <button onClick={() => setSettingsOpen(false)} className="w-full text-left flex items-center gap-3 py-3 px-2 hover:bg-muted/50 rounded-md transition-colors"><span className="font-medium">{label}</span></button>))}
        <div className="border-t my-2" /><div className="px-2 py-2"><div className="text-sm font-medium mb-1">Appearance</div><p className="text-xs text-muted-foreground mb-2">Choose how FayaFlex looks. "System" follows your phone's day / night setting automatically.</p><div className="grid grid-cols-3 gap-2">{([{ value: "light", label: "Light", Icon: Sun }, { value: "dark", label: "Dark", Icon: Moon }, { value: "system", label: "System", Icon: Monitor }] as const).map(({ value, label, Icon }) => <Button key={value} variant={theme === value ? "default" : "outline"} className="flex-col h-auto py-3 gap-1" onClick={() => setTheme(value)}><Icon className="h-4 w-4" /><span className="text-xs">{label}</span></Button>)}</div></div>
        <div className="border-t my-2" /><div className="px-2 py-2"><div className="text-sm font-medium mb-1">Route privacy</div><p className="text-xs text-muted-foreground mb-2">Controls how your GPS route appears on auto-posted workouts. Changes only apply to new posts.</p><div className="flex flex-col gap-1">{[{ value: "exact", label: "Show full route" }, { value: "fuzzed", label: "Hide start & end (recommended)" }, { value: "hidden", label: "Don't show route" }].map(({ value, label }) => <Button key={value} variant={privacy === value ? "default" : "outline"} className="justify-start" onClick={() => setPrivacy(value)}>{privacy === value && <Check className="h-3.5 w-3.5 mr-1" />}{label}</Button>)}</div></div>
        <div className="border-t my-2" />{link("/delete-account", <button onClick={() => setSettingsOpen(false)} className="w-full flex items-center gap-3 py-3 px-2 hover:bg-destructive/10 rounded-md text-destructive font-medium">Delete Account</button>)}
        <button className="w-full flex items-center gap-3 py-3 px-2 hover:bg-destructive/10 rounded-md text-destructive font-medium" onClick={() => { setSettingsOpen(false); setLogoutOpen(true); }}>Log Out</button>
      </div></DialogContent></Dialog>
      <AlertDialog open={logoutOpen} onOpenChange={setLogoutOpen}><AlertDialogContent className="profile-redesign"><AlertDialogHeader><AlertDialogTitle>Log Out</AlertDialogTitle><AlertDialogDescription>Are you sure you want to log out? You'll need to sign in again to access your account.</AlertDialogDescription></AlertDialogHeader><AlertDialogFooter><AlertDialogCancel>Cancel</AlertDialogCancel><AlertDialogAction onClick={() => setLogoutOpen(false)} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">Log Out</AlertDialogAction></AlertDialogFooter></AlertDialogContent></AlertDialog>
      <Dialog open={editOpen} onOpenChange={setEditOpen}><DialogContent className="profile-redesign max-w-md p-0 overflow-hidden"><div className="flex items-center justify-between px-4 py-3 border-b"><Flame className="h-6 w-6 text-orange-500" /><DialogTitle className="text-lg font-semibold">Edit Profile</DialogTitle><button onClick={() => setEditOpen(false)} className="p-1 rounded-full hover:bg-muted"><X className="h-5 w-5" /></button></div>
        <div className="px-4 pb-4 max-h-[70vh] overflow-y-auto"><p className="text-center text-sm text-muted-foreground mb-4">Update your profile information</p><div className="space-y-4">
          <div className="space-y-2"><Label htmlFor="profile-first-name">First Name</Label><Input id="profile-first-name" value={firstName} onChange={(event) => setFirstName(event.target.value)} placeholder="First name" /></div>
          <div className="space-y-2"><Label htmlFor="profile-last-name">Last Name</Label><Input id="profile-last-name" value={lastName} onChange={(event) => setLastName(event.target.value)} placeholder="Last name" /></div>
          <div className="space-y-2"><Label htmlFor="profile-email">Email</Label><Input id="profile-email" value={fixture.user.email} readOnly className="bg-muted/50" /></div>
          <div className="flex flex-col items-center py-4"><div className="relative">{previewImage ? <img src={previewImage} alt="Profile preview" className="h-24 w-24 rounded-full border-4 border-background shadow-lg object-cover" /> : <AvatarSprite id={avatarId} className="h-24 w-24 border-4 border-background shadow-lg" />}<div className="absolute -bottom-1 -right-1 h-8 w-8 rounded-full bg-orange-500 flex items-center justify-center border-2 border-background"><Flame className="h-4 w-4 text-white" /></div></div></div>
          <div className="flex justify-center gap-2"><Button type="button" variant="outline" size="sm" onClick={() => uploadRef.current?.click()}><Upload className="h-4 w-4 mr-2" />Upload</Button><Button type="button" variant="outline" size="sm" onClick={() => cameraRef.current?.click()}><Camera className="h-4 w-4 mr-2" />Take Photo</Button><Button type="button" variant="outline" size="sm" onClick={() => document.getElementById("profile-avatar-grid")?.scrollIntoView({ behavior: "smooth" })}>Choose Avatar</Button></div>
          <input ref={uploadRef} type="file" accept="image/*" onChange={handleFile} className="hidden" /><input ref={cameraRef} type="file" accept="image/*" capture="user" onChange={handleFile} className="hidden" />
          <div className="space-y-2" id="profile-avatar-grid"><Label>Choose Your Avatar</Label><div className="grid grid-cols-6 gap-2">{fitnessAvatars.map((avatar) => <button key={avatar.id} type="button" onClick={() => { setAvatarId(avatar.id); setPreviewImage(null); }} className={`relative h-10 w-10 rounded-full overflow-hidden hover-elevate ${!previewImage && avatarId === avatar.id ? "ring-2 ring-primary ring-offset-2" : ""}`} style={{ backgroundImage: `url(${sprite})`, backgroundSize: "500%", backgroundPosition: `${avatar.col * 25}% ${avatar.row * 25}%` }}>{!previewImage && avatarId === avatar.id && <div className="absolute inset-0 flex items-center justify-center bg-black/30"><Check className="h-5 w-5 text-white" /></div>}</button>)}</div></div>
          <div className="space-y-2"><Label htmlFor="profile-bio">Bio</Label><textarea id="profile-bio" className="w-full min-h-[80px] px-3 py-2 border rounded-md bg-background text-sm resize-none focus:outline-none focus:ring-2 focus:ring-primary" placeholder="Tell us about your fitness journey..." /></div>
          <div className="space-y-2"><Label htmlFor="profile-city">City</Label><Input id="profile-city" value={city} onChange={(event) => setCity(event.target.value)} placeholder="Search for a city" /></div>
          <div className="space-y-2"><Label htmlFor="profile-bmr">BMR (Basal Metabolic Rate)</Label><Input id="profile-bmr" type="number" min={500} max={5000} value={bmr || ""} onChange={(event) => setBmr(event.target.value ? parseInt(event.target.value) : null)} placeholder="e.g. 1800" /><p className="text-xs text-muted-foreground">Used by Android devices to calculate active calories from total calories burned. Typical range: 1200-2500 kcal.</p></div>
        </div></div><div className="flex gap-3 px-4 py-4 border-t bg-background"><Button type="button" variant="outline" className="flex-1" onClick={() => setEditOpen(false)}>Cancel</Button><Button type="button" className="flex-1 bg-primary hover:bg-primary/90" onClick={() => setEditOpen(false)}>Save</Button></div>
      </DialogContent></Dialog>
    </div>
  );
}

export default Current;