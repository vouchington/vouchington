/** Newest vouches by anyone. The voter breaks ties, so a capped newest-first read needs no sort. */
export const NEWEST_URL_VOUCHES_INDEX = `CREATE INDEX IF NOT EXISTS idx_relation__user__vouch__url__created_at
ON relation__user__vouch__url (created_at DESC, object_id DESC, subject_id DESC)
WHERE deleted_at IS NULL;`
