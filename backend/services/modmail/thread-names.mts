import sql from 'sql-template-strings'

export const MODMAIL_THREAD_COLUMNS = sql`
  id, channel_type, title, community_id, subject_user_id,
  assigned_moderator_user_id, assigned_at, resolved_at, resolved_by_id,
  created_by_id, created_at, updated_at,
  (SELECT username FROM view_embedded_users WHERE id = conversations.subject_user_id) AS subject_username,
  (SELECT username FROM view_embedded_users WHERE id = conversations.assigned_moderator_user_id) AS assigned_moderator_username`
