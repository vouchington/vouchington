/* getFacebookSyncAccount */ SELECT id, user_id, access_token_ciphertext FROM facebook_accounts WHERE facebook_user_id = $1 AND access_token_ciphertext IS NOT NULL
