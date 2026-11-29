-- migration-mode: online
CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_copyright_notice_submissions__unassessed
  ON copyright_notice_submissions (id)
  WHERE current_assessment_identity_id IS NULL;
