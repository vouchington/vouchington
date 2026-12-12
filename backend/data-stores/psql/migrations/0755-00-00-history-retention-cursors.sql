-- One checkpoint per bounded history sweep. The upper id is frozen for a pass so
-- concurrent inserts cannot extend it. Age-only families retain their cursor
-- and advance the end only after a completed pass.
CREATE TYPE history_retention_cleanup_names AS ENUM (
  'empty_experience_series',
  'dynamic_configuration_revisions',
  'rss_feed_setting_changes',
  'fediverse_instance_integration_changes',
  'community_agent_prompt_revisions',
  'followed_user_import_requests',
  'pending_user_import_requests',
  'copyright_trusted_flagger_changes',
  'post_revisions',
  'topic_revisions',
  'post_clearance_changes',
  'community_post_review_changes',
  'ai_usage_records',
  'mcp_call_audit_events',
  'reporting_source_day_events',
  'session_referral_attributions',
  'membership_changes',
  'review_dispute_lifecycle_changes',
  'membership_refund_attributions',
  'membership_lineage_bindings'
);

CREATE TABLE IF NOT EXISTS history_retention_cursors (
  cleanup_name history_retention_cleanup_names PRIMARY KEY,
  cursor_id UUID,
  cursor_released_at TIMESTAMPTZ,
  sweep_cutoff_id UUID,
  sweep_reference_month_on DATE,
  is_sweep_complete BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE TRIGGER trigger_history_retention_cursors_updated_at
BEFORE UPDATE ON history_retention_cursors
FOR EACH ROW EXECUTE FUNCTION fn_update_updated_at();

COMMENT ON TYPE history_retention_cleanup_names IS 'Independent bounded config, setting, and import history sweeps.';
COMMENT ON TABLE history_retention_cursors IS 'Durable UUIDv7 progress for bounded history retention passes.';
COMMENT ON COLUMN history_retention_cursors.cleanup_name IS 'History family whose pass this row checkpoints.';
COMMENT ON COLUMN history_retention_cursors.cursor_id IS 'Last raw candidate id scanned, even when its row was a keeper.';
COMMENT ON COLUMN history_retention_cursors.cursor_released_at IS 'Release time paired with cursor_id for lineage retention, even after deletion.';
COMMENT ON COLUMN history_retention_cursors.sweep_cutoff_id IS 'Frozen exclusive upper bound for the active pass, or the last completed bound for monotonic families. For lineage retention, the UUIDv7 timestamp is the exclusive upper bound on released_at. Other families use the UUIDv7 as an ID bound.';
COMMENT ON COLUMN history_retention_cursors.sweep_reference_month_on IS 'UTC month in which the active or last completed monthly retention pass began.';
COMMENT ON COLUMN history_retention_cursors.is_sweep_complete IS 'Completed pass marker; the next pass may advance its frozen end.';
COMMENT ON COLUMN history_retention_cursors.updated_at IS 'Time the pass checkpoint last changed.';
