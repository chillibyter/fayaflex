SELECT toMonday(toDate(w.created_at,'Africa/Johannesburg')) period,w.event_name,count() events,uniqExact(w.session_id) visitors FROM website_event w WHERE w.event_type=2
 AND w.event_name IN ('push_permission_answered','reaction_added','reaction_removed')
 AND w.created_at>='2026-12-06 22:00:00'
 AND w.created_at<'2026-12-20 22:00:00'
 AND w.event_id NOT IN (select event_id from event_data where (data_key='role' and string_value='owner') or (data_key='instrumentation_test' and string_value='true')) GROUP BY period,w.event_name ORDER BY period,w.event_name
