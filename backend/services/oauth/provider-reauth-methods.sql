/* getProviderReAuthMethods */ SELECT provider FROM (
  SELECT 'apple' AS provider FROM apple_accounts WHERE user_id = $1
  UNION ALL SELECT 'google' FROM google_accounts WHERE user_id = $1
  UNION ALL SELECT 'facebook' FROM facebook_accounts WHERE user_id = $1
  UNION ALL SELECT 'x' FROM x_accounts WHERE user_id = $1
  UNION ALL SELECT 'linkedin' FROM linkedin_accounts WHERE user_id = $1
  UNION ALL SELECT 'microsoft' FROM microsoft_accounts WHERE user_id = $1
  UNION ALL SELECT 'github' FROM github_accounts WHERE user_id = $1
) linked WHERE EXISTS (SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL)
