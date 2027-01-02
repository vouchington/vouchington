import sql from 'sql-template-strings'

/** Both block keys are non-null. Each direction can use its own leading index column. */
export function blockedPeople(viewer: string) {
  return sql`SELECT object_id FROM relation__user__block__user WHERE deleted_at IS NULL AND subject_id=${viewer}
        UNION ALL
        SELECT subject_id FROM relation__user__block__user WHERE deleted_at IS NULL AND object_id=${viewer}`
}
