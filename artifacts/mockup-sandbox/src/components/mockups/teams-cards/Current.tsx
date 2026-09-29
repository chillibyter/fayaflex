import "./_group.css";
import TeamCard from "./_shared/TeamCard";
import { sampleTeams } from "./_shared/data";

export function Current() {
  return (
    <main className="teams-cards-preview min-h-screen bg-background text-foreground">
      <div className="mx-auto max-w-[390px] px-4 pt-7 pb-10">
        <header className="mb-5">
          <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-primary">FayaFlex / Teams</p>
          <h1 className="mt-1 text-2xl font-bold tracking-tight">My Teams</h1>
          <p className="mt-1 text-sm text-muted-foreground">Move together. Win together.</p>
          <p className="mt-2 text-[11px] text-muted-foreground">Preview · fictional sample data</p>
        </header>
        <div className="flex flex-col gap-4">
          {sampleTeams.map((team) => <TeamCard key={team.teamId} {...team} />)}
        </div>
      </div>
    </main>
  );
}