import { useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import type { ChallengeInput, GlobalChallenge } from "@/hooks/use-global-challenges";

const rand = (cents: number) => (cents / 100).toFixed(2);
export const formatRand = (cents: number) => new Intl.NumberFormat("en-ZA", { style: "currency", currency: "ZAR" }).format(cents / 100);
export const localDate = (value: string) => value.slice(0, 10);
export const formatChallengeDate = (value: string) => {
  const date = localDate(value);
  return /^\d{4}-\d{2}-\d{2}$/.test(date)
    ? new Intl.DateTimeFormat("en-ZA", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" }).format(new Date(`${date}T12:00:00Z`))
    : value;
};

export default function GlobalChallengeForm({ initial, pending, onSubmit, onCancel }: {
  initial?: GlobalChallenge;
  pending: boolean;
  onSubmit: (data: ChallengeInput) => void;
  onCancel: () => void;
}) {
  const [title, setTitle] = useState(initial?.title ?? "October 14-Day Challenge");
  const [description, setDescription] = useState(initial?.description ?? "");
  const [startDate, setStartDate] = useState(localDate(initial?.startDate ?? "2026-10-01"));
  const [endDate, setEndDate] = useState(localDate(initial?.endDate ?? "2026-10-14"));
  const [teamPrize, setTeamPrize] = useState(rand(initial?.teamPrizeCents ?? 0));
  const [individualPrize, setIndividualPrize] = useState(rand(initial?.individualPrizeCents ?? 0));
  const [error, setError] = useState("");
  const submit = (event: FormEvent) => {
    event.preventDefault();
    const toCents = (value: string) => Math.round(Number(value) * 100);
    if (!title.trim() || !startDate || !endDate || endDate < startDate) {
      setError("Add a title and a valid start and end date.");
      return;
    }
    if ([teamPrize, individualPrize].some(v => !/^\d+(\.\d{1,2})?$/.test(v)) || [teamPrize, individualPrize].some(v => !Number.isSafeInteger(toCents(v)))) {
      setError("Enter non-negative rand amounts with no more than two decimal places.");
      return;
    }
    setError("");
    onSubmit({ title: title.trim(), description: description.trim(), startDate, endDate, teamPrizeCents: toCents(teamPrize), individualPrizeCents: toCents(individualPrize) });
  };
  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-2"><Label htmlFor="gc-title">Title</Label><Input id="gc-title" value={title} onChange={e => setTitle(e.target.value)} maxLength={120} required /></div>
      <div className="space-y-2"><Label htmlFor="gc-description">Description</Label><Textarea id="gc-description" value={description} onChange={e => setDescription(e.target.value)} placeholder="Tell everyone what they're competing for." /></div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2"><Label htmlFor="gc-start">Starts (SAST)</Label><Input id="gc-start" type="date" value={startDate} onChange={e => setStartDate(e.target.value)} required /></div>
        <div className="space-y-2"><Label htmlFor="gc-end">Ends inclusive (SAST)</Label><Input id="gc-end" type="date" min={startDate} value={endDate} onChange={e => setEndDate(e.target.value)} required /></div>
      </div>
      <div className="grid grid-cols-2 gap-3">
        <div className="space-y-2"><Label htmlFor="gc-team-prize">Team prize (R)</Label><Input id="gc-team-prize" type="number" inputMode="decimal" min="0" step="0.01" value={teamPrize} onChange={e => setTeamPrize(e.target.value)} required /></div>
        <div className="space-y-2"><Label htmlFor="gc-individual-prize">Individual prize (R)</Label><Input id="gc-individual-prize" type="number" inputMode="decimal" min="0" step="0.01" value={individualPrize} onChange={e => setIndividualPrize(e.target.value)} required /></div>
      </div>
      <p className="text-xs text-muted-foreground">Save a draft with zero prizes. Both prizes must be positive before publishing. Times use Africa/Johannesburg.</p>
      {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
      <div className="flex justify-end gap-2"><Button type="button" variant="outline" onClick={onCancel} disabled={pending}>Cancel</Button><Button type="submit" disabled={pending}>{pending ? "Saving…" : "Save challenge"}</Button></div>
    </form>
  );
}