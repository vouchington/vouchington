-- The recovery sweep pages open work by id, so terminal and dead-lettered rows never enter its keyset walk.
CREATE INDEX IF NOT EXISTS idx_copyright_dsa_statement_submissions__open
  ON copyright_dsa_statement_submissions (id)
  WHERE submitted_at IS NULL AND failed_at IS NULL AND dead_lettered_at IS NULL;
