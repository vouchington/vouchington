ALTER TABLE eval_sets ADD COLUMN archived_at timestamptz,
  ADD COLUMN precision_floor double precision NOT NULL DEFAULT 0.9
    CONSTRAINT chk_eval_sets__precision_floor CHECK (precision_floor BETWEEN 0 AND 1);
ALTER TABLE eval_cases ADD COLUMN archived_at timestamptz;
CREATE INDEX idx_eval_sets__active_scope ON eval_sets (community_id, id DESC) WHERE archived_at IS NULL;
COMMENT ON COLUMN eval_sets.archived_at IS 'Removed from management and new admissions. Retain immutable run history.';
COMMENT ON COLUMN eval_sets.precision_floor IS 'Minimum precision for suggested classifier bounds.';
COMMENT ON COLUMN eval_cases.archived_at IS 'Excluded from new runs. Frozen observations still reference this case.';
