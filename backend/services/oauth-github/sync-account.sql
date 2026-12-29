/* getGithubSyncAccount */ SELECT id, user_id, access_token_ciphertext FROM github_accounts WHERE github_user_id = $1 AND access_token_ciphertext IS NOT NULL
