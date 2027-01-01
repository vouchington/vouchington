/* getStaleGithubFriendIds */ SELECT github_friend_id
FROM github_friends
WHERE github_account_id = $1 AND last_observed_at < $2::timestamptz AND github_friend_id > $4
ORDER BY github_friend_id
LIMIT $3
