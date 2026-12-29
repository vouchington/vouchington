/* getStaleFacebookFriendIds */ SELECT facebook_friend_id
FROM facebook_friends
WHERE facebook_account_id = $1 AND last_observed_at < $2::timestamptz AND facebook_friend_id > $4
ORDER BY facebook_friend_id
LIMIT $3
