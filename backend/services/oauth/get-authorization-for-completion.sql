/* getAuthorizationForCompletion */ SELECT *
FROM view_oauth_authorization_current_records
WHERE id = $1
  AND ($2::timestamptz IS NULL OR (status = 'completion_ready' AND expires_at > $2))
-- lock-reason: prevents: two completions attaching an account or issuing sessions from one ready flow; writer: competing completeOAuthAuthorizationTransaction calls
FOR UPDATE
