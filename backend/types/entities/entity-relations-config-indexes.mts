/** Newest vouches by anyone, for the community scope of web search. */
export const NEWEST_URL_VOUCHES_INDEX = `CREATE INDEX IF NOT EXISTS idx_relation__user__vouch__url__created_at
ON relation__user__vouch__url (created_at DESC, object_id DESC) INCLUDE (subject_id)
WHERE deleted_at IS NULL;`
