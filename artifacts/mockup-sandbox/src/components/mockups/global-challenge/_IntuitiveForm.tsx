import { useState, type FormEvent } from "react";
import type { ChallengeInput, GlobalChallenge } from "./_preview";

export function IntuitiveForm({ initial, pending, onSubmit, onCancel }: {
  initial: GlobalChallenge; pending: boolean; onSubmit: (value: ChallengeInput) => void; onCancel: () => void;
}) {
  const [title, setTitle] = useState(initial.title);
  const [description, setDescription] = useState(initial.description);
  const [startDate, setStartDate] = useState(initial.startDate.slice(0, 10));
  const [endDate, setEndDate] = useState(initial.endDate.slice(0, 10));
  const [teamPrize, setTeamPrize] = useState((initial.teamPrizeCents / 100).toFixed(2));
  const [individualPrize, setIndividualPrize] = useState((initial.individualPrizeCents / 100).toFixed(2));
  const [error, setError] = useState("");

  const submit = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validMoney = (value: string) => /^\d+(\.\d{1,2})?$/.test(value) && Number.isSafeInteger(Math.round(Number(value) * 100));
    if (!title.trim() || !startDate || !endDate || endDate < startDate) {
      setError("Add a title and check that the end date is on or after the start date.");
      return;
    }
    if (!validMoney(teamPrize) || !validMoney(individualPrize)) {
      setError("Enter valid rand amounts, with up to two decimal places.");
      return;
    }
    setError("");
    onSubmit({
      title: title.trim(), description: description.trim(), startDate, endDate,
      teamPrizeCents: Math.round(Number(teamPrize) * 100),
      individualPrizeCents: Math.round(Number(individualPrize) * 100),
    });
  };

  return <form onSubmit={submit}>
    <p>Update the essentials. Changes save without publishing.</p>
    <div className="fi-field"><label htmlFor="fi-title">Challenge name</label><input id="fi-title" required maxLength={120} value={title} onChange={event => setTitle(event.target.value)} /></div>
    <div className="fi-field"><label htmlFor="fi-description">Short invitation</label><textarea id="fi-description" value={description} onChange={event => setDescription(event.target.value)} placeholder="Tell the community what this challenge is about." /></div>
    <div className="fi-form-grid">
      <div className="fi-field"><label htmlFor="fi-start">Starts · SAST</label><input id="fi-start" type="date" required value={startDate} onChange={event => setStartDate(event.target.value)} /></div>
      <div className="fi-field"><label htmlFor="fi-end">Ends · SAST (included)</label><input id="fi-end" type="date" required min={startDate} value={endDate} onChange={event => setEndDate(event.target.value)} /></div>
    </div>
    <div className="fi-form-grid">
      <div className="fi-field"><label htmlFor="fi-team-prize">Team prize · R</label><input id="fi-team-prize" type="number" required min="0" step=".01" inputMode="decimal" value={teamPrize} onChange={event => setTeamPrize(event.target.value)} /></div>
      <div className="fi-field"><label htmlFor="fi-individual-prize">Individual prize · R</label><input id="fi-individual-prize" type="number" required min="0" step=".01" inputMode="decimal" value={individualPrize} onChange={event => setIndividualPrize(event.target.value)} /></div>
    </div>
    <p className="fi-owner-note">Prize eligibility depends on minimum participation. No minimum is defined here yet. Specify and communicate the requirements before promoting this challenge. Both prizes must be greater than zero to publish.</p>
    {error && <p role="alert" className="fi-error">{error}</p>}
    <div className="fi-dialog-actions"><button type="button" className="fi-button secondary" onClick={onCancel} disabled={pending}>Keep editing later</button><button type="submit" className="fi-button" disabled={pending}>{pending ? "Saving…" : "Save changes"}</button></div>
  </form>;
}