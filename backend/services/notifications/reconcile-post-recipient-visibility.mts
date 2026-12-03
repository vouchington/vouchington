export const POST_NOTIFICATION_RECIPIENT_VISIBILITY = `
  (rel.subject_id = $11 OR (($13 = 'everyone' OR $13 = 'users' OR ($13 = 'followers' AND EXISTS (
    SELECT 1 FROM relation__user__follow__user follow
    WHERE follow.subject_id = rel.subject_id AND follow.object_id = $11 AND follow.deleted_at IS NULL
  )) OR ($13 = 'mutual_followers' AND EXISTS (
    SELECT 1 FROM relation__user__follow__user viewer_follow
    WHERE viewer_follow.subject_id = rel.subject_id AND viewer_follow.object_id = $11 AND viewer_follow.deleted_at IS NULL
  ) AND EXISTS (
    SELECT 1 FROM relation__user__follow__user creator_follow
    WHERE creator_follow.subject_id = $11 AND creator_follow.object_id = rel.subject_id AND creator_follow.deleted_at IS NULL
  ))) AND ($12 = 'public' OR $13 = 'users' OR ($13 = 'followers' AND EXISTS (
    SELECT 1 FROM relation__user__follow__user direct_access_follow
    WHERE direct_access_follow.subject_id = rel.subject_id AND direct_access_follow.object_id = $11 AND direct_access_follow.deleted_at IS NULL
  )) OR ($13 = 'mutual_followers' AND EXISTS (
    SELECT 1 FROM relation__user__follow__user direct_access_viewer_follow
    WHERE direct_access_viewer_follow.subject_id = rel.subject_id AND direct_access_viewer_follow.object_id = $11 AND direct_access_viewer_follow.deleted_at IS NULL
  ) AND EXISTS (
    SELECT 1 FROM relation__user__follow__user direct_access_creator_follow
    WHERE direct_access_creator_follow.subject_id = $11 AND direct_access_creator_follow.object_id = rel.subject_id AND direct_access_creator_follow.deleted_at IS NULL
  )))))`
