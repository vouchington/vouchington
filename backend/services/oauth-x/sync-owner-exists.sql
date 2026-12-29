/* xSyncOwnerExists */ SELECT 1 FROM x_accounts
WHERE id = $1 AND user_id = $2
  AND EXISTS (SELECT 1 FROM users WHERE id = $2::uuid AND deleted_at IS NULL)
  AND (friend_edges_invalidated_at IS NULL OR friend_edges_invalidated_at < $3::timestamptz)
