/* deleteXFriendBatch */ DELETE FROM x_friends
WHERE x_account_id = $1
  AND x_friend_id = ANY($2::text[])
  AND last_observed_at < $3::timestamptz
  AND EXISTS (SELECT 1 FROM x_accounts owner JOIN users ON users.id = owner.user_id
    WHERE owner.id = $1::uuid AND owner.user_id = $4::uuid AND users.deleted_at IS NULL
      AND (owner.friend_edges_invalidated_at IS NULL OR owner.friend_edges_invalidated_at < $3::timestamptz))
