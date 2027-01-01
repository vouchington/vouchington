/* persistFacebookFriendBatch */ INSERT INTO facebook_friends (facebook_account_id, facebook_friend_id, friend_facebook_account_id, last_observed_at)
SELECT $1::uuid, friend_id,
  (SELECT CASE WHEN user_id IS NOT NULL THEN id END FROM facebook_accounts
   WHERE facebook_user_id = friend_id), $3::timestamptz
FROM UNNEST($2::text[]) AS friend_id
WHERE EXISTS (SELECT 1 FROM facebook_accounts owner JOIN users ON users.id = owner.user_id
  WHERE owner.id = $1::uuid AND owner.user_id = $4::uuid AND users.deleted_at IS NULL
    AND (owner.friend_edges_invalidated_at IS NULL OR owner.friend_edges_invalidated_at < $3::timestamptz))
ORDER BY $1, friend_id
ON CONFLICT (facebook_account_id, facebook_friend_id) DO UPDATE SET
  friend_facebook_account_id = EXCLUDED.friend_facebook_account_id,
  last_observed_at = EXCLUDED.last_observed_at
WHERE facebook_friends.last_observed_at <= EXCLUDED.last_observed_at
