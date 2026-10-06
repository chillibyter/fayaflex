import type { GlobalChallengeDetails } from "@shared/globalChallenge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";

export default function ChallengePrizeEligibility({ detail, canManage, pending, review }: {
  detail: GlobalChallengeDetails;
  canManage: boolean;
  pending: boolean;
  review: (activityId: string, effectiveAt: string, approved: boolean) => void;
}) {
  const eligibility = detail.prizeEligibility;
  if (!eligibility) return null;
  return <Card>
    <CardHeader><CardTitle className="text-base">Prize eligibility</CardTitle></CardHeader>
    <CardContent className="space-y-3 pt-0">
      <p className="font-semibold" role="status">{eligibility.requiredMembers === 0 ? "No minimum participant requirement for prizes." : `${eligibility.qualifyingMembers} / ${eligibility.requiredMembers} qualifying active members — ${eligibility.eligible ? "Prizes unlocked" : "Prizes locked"}`}</p>
      <p className="text-sm text-muted-foreground">Only registered entrants with at least one eligible workout above zero calories during the 14-day challenge count. Manual activity requires owner audit approval; evidence is optional. No daily participation or per-team minimum is required.</p>
      {!eligibility.eligible && <p className="text-sm">Results cannot be finalized until at least {eligibility.requiredMembers} members qualify. Payouts remain manual.</p>}
      {canManage && detail.challenge.status !== "finalized" && <>
        <p className="text-sm text-muted-foreground">Review manual activity below before finalizing. Approval applies to this version only. These approvals affect the qualifying-member count, not the existing calorie standings or team-average scoring.</p>
        {detail.manualReviews?.length ? <ul className="space-y-3">
          {detail.manualReviews.map(item => <li key={`${item.activityId}:${item.effectiveAt}`} className="rounded-md border p-3 space-y-2">
            <p className="text-sm font-medium">{item.userName} · {item.date} · {item.calories} calories</p>
            <p className="text-xs text-muted-foreground">{item.source || "Unknown historical source"} · {item.approved ? "Approved" : "Not approved"}</p>
            {item.attachmentUrl && /^(https?:\/\/|\/(?!\/))/i.test(item.attachmentUrl) && <a className="block text-sm underline" href={item.attachmentUrl} target="_blank" rel="noopener noreferrer">View supporting evidence</a>}
            <Button size="sm" variant={item.approved ? "outline" : "default"} disabled={pending || detail.challenge.status !== "published"} onClick={() => review(item.activityId, item.effectiveAt, !item.approved)}>
              {item.approved ? "Revoke approval" : "Approve after audit"}
            </Button>
          </li>)}
        </ul> : <p className="text-sm text-muted-foreground">No eligible manual activity to review.</p>}
      </>}
      {detail.challenge.status === "finalized" && <p className="text-sm text-muted-foreground">This eligibility count was locked with the final results. Payouts are handled manually.</p>}
    </CardContent>
  </Card>;
}