import { Eye, Shield } from "lucide-react";

export default function ChallengeViewToggle({ ownerView, onChange, disabled = false }: {
  ownerView: boolean;
  onChange: (ownerView: boolean) => void;
  disabled?: boolean;
}) {
  return <div className="fi-view-switch">
    <div role="group" aria-label="Challenge view">
      <button type="button" aria-pressed={ownerView} disabled={disabled} onClick={() => onChange(true)}><Shield size={15} />Owner view</button>
      <button type="button" aria-pressed={!ownerView} disabled={disabled} onClick={() => onChange(false)}><Eye size={15} />Normal view</button>
    </div>
    <p>{ownerView ? "Management tools are visible." : "Participant view. Your account permissions and entries are unchanged."}</p>
  </div>;
}