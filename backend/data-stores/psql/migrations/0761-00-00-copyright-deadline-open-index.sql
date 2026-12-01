-- The restoration sweep pages open deadlines by id; resolved and cancelled deadlines are durable
-- statutory records, so a walk of the primary key would grow with that history.
CREATE INDEX IF NOT EXISTS idx_copyright_notice_deadlines__open
  ON copyright_notice_deadlines (id)
  WHERE resolved_at IS NULL AND cancelled_at IS NULL;
