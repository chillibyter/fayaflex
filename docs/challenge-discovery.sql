-- Published website analytics (ClickHouse). Use two adjacent complete Monday–Sunday
-- SAST weeks; replace both UTC bounds. No output row means no observed denominator.
SELECT period, count() viewing_visits, sum(home_start) home_starts, sum(list_start) list_starts, sum(direct_start) direct_starts, sum(unknown_start) unlabelled_starts, sum(listed) list_visits, sum(detail) detail_visits, sum(entered) already_entered, sum(eligible_view) open_unjoined, countIf(open_step>=2) open_starts, countIf(step>=2) starts, countIf(step=3) confirmed, countIf(failure=3) failed, countIf(board=2) standings, countIf(after_join=4) standings_after_join FROM (
 SELECT period,visit_id,max(viewed AND loc='challenge_list') listed,max(viewed AND loc='challenge_detail') detail,max(viewed AND status='entered') entered,max(viewed AND status='not_entered' AND registration='open') eligible_view,
 windowFunnel(1800)(ts,viewed,started AND src='home')=2 home_start,
 windowFunnel(1800)(ts,viewed,started AND src='list')=2 list_start,
 windowFunnel(1800)(ts,viewed,started AND src IN ('direct','direct_join','direct_standings'))=2 direct_start,
 windowFunnel(1800)(ts,viewed,started AND src='')=2 unknown_start,
 windowFunnel(1800)(ts,viewed AND status='not_entered' AND registration='open',started,joined) open_step,
 windowFunnel(1800)(ts,viewed,started,joined) step,
 windowFunnel(1800)(ts,viewed,started,failed_entry) failure,
 windowFunnel(1800)(ts,viewed,opened) board,
 windowFunnel(1800)(ts,viewed,started,joined,opened) after_join
 FROM (
 SELECT toMonday(toDate(w.created_at,'Africa/Johannesburg')) period,w.visit_id visit_id,w.created_at ts,w.event_id eid,
 w.event_name='global_challenge_viewed' viewed,w.event_name='global_challenge_entry_started' started,w.event_name='global_challenge_entry_succeeded' joined,w.event_name='global_challenge_entry_failed' failed_entry,w.event_name='global_challenge_standings_opened' opened,
 ifNull(maxIf(p.string_value,p.data_key='source'),'') src,maxIf(p.string_value,p.data_key='location') loc,maxIf(p.string_value,p.data_key='entry_status') status,maxIf(p.string_value,p.data_key='registration') registration,maxIf(p.string_value,p.data_key='role') actor
 FROM website_event w INNER JOIN event_data p ON w.event_id=p.event_id
 WHERE w.created_at >= '2026-12-06 22:00:00' AND w.created_at < '2026-12-20 22:00:00' AND w.event_type=2 AND w.event_name LIKE 'global_challenge_%'
 GROUP BY period,visit_id,ts,eid,w.event_name HAVING actor='participant' AND countIf(p.data_key='instrumentation_test' AND p.string_value='true')=0
 ) GROUP BY period,visit_id HAVING step>=1
) GROUP BY period ORDER BY period
