/* getStaleXFriendIds */ SELECT x_friend_id
FROM x_friends
WHERE x_account_id = $1 AND last_observed_at < $2::timestamptz AND x_friend_id > $4
ORDER BY x_friend_id
LIMIT $3
