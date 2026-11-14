export function deadlineMinutes(remainingMs: number): number | null {
  return remainingMs > 0 && remainingMs <= 125 * 60000 ? Math.ceil(remainingMs/60000) : null;
}
export function closeRankGap(standings: {calories:number;rank:number}[], index:number) {
  const member=standings[index];
  if (!member || member.calories<=0) return null;
  const ahead=standings.slice(0,index).reverse().find(p=>p.calories>member.calories);
  if (!ahead) return null;
  const gap=ahead.calories-member.calories;
  return gap>0 && gap<=200 ? {gap,rank:ahead.rank} : null;
}
