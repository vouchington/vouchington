CREATE TABLE copyright_notice_cache_purge_work_items (
  id uuid DEFAULT uuidv7() CONSTRAINT pk_copyright_cache_purge_work_items PRIMARY KEY,
  copyright_notice_action_work_item_id uuid NOT NULL
    CONSTRAINT fk_copyright_cache_purge_work_items__action
    REFERENCES copyright_notice_action_work_items(id) ON DELETE CASCADE,
  is_legal_removal boolean NOT NULL,
  attempt_count integer NOT NULL DEFAULT 0
    CONSTRAINT chk_copyright_cache_purge_work_items__attempt_count CHECK (attempt_count >= 0),
  available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  lease_token uuid,
  lease_expires_at timestamptz,
  completed_at timestamptz,
  last_error_message text
    CONSTRAINT chk_copyright_cache_purge_work_items__last_error_message
    CHECK (char_length(last_error_message) BETWEEN 1 AND 4096),
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_copyright_cache_purge_work_items__lease
    CHECK ((lease_token IS NULL) = (lease_expires_at IS NULL))
);

CREATE INDEX idx_copyright_notice_cache_purge_work_items__due
  ON copyright_notice_cache_purge_work_items (available_at, id) WHERE completed_at IS NULL;
CREATE INDEX idx_copyright_notice_cache_purge_work_items__action
  ON copyright_notice_cache_purge_work_items (copyright_notice_action_work_item_id, id);

CREATE TRIGGER trigger_copyright_cache_purge_work_items_updated_at
BEFORE UPDATE ON copyright_notice_cache_purge_work_items
FOR EACH ROW EXECUTE FUNCTION fn_update_updated_at();

COMMENT ON TABLE copyright_notice_cache_purge_work_items IS 'outcome-committed-with-domain-rows - a cache purge owed by a copyright action, written with its terminal outcome or edge denial and retried without an attempt limit until it succeeds. It is separate from the action work item so that retries never advance the case legal clock.
Retention window: the owning action work item.
Retention owner: copyright case purge, by cascade from copyright_notice_action_work_items.';
COMMENT ON COLUMN copyright_notice_cache_purge_work_items.id IS 'Identity of one owed purge. An intent that is denied, reopened or replayed can owe more than one.';
COMMENT ON COLUMN copyright_notice_cache_purge_work_items.copyright_notice_action_work_item_id IS 'Action whose placement owner caches are purged.';
COMMENT ON COLUMN copyright_notice_cache_purge_work_items.is_legal_removal IS 'True when the placement was removed from public view, so RSS snapshots and the CDN legal-removal tag are purged too.';
COMMENT ON COLUMN copyright_notice_cache_purge_work_items.attempt_count IS 'Attempts started; sets the retry delay and never ends the work.';
COMMENT ON COLUMN copyright_notice_cache_purge_work_items.available_at IS 'Earliest time of the next attempt, moved forward when one starts.';
COMMENT ON COLUMN copyright_notice_cache_purge_work_items.lease_token IS 'Attempt that currently owns the purge; only it can record the result.';
COMMENT ON COLUMN copyright_notice_cache_purge_work_items.lease_expires_at IS 'Time another attempt may take over an attempt that never reported back.';
COMMENT ON COLUMN copyright_notice_cache_purge_work_items.completed_at IS 'Time the purge was confirmed; NULL while it is owed.';
COMMENT ON COLUMN copyright_notice_cache_purge_work_items.last_error_message IS 'Failure of the latest attempt.';
COMMENT ON COLUMN copyright_notice_cache_purge_work_items.created_at IS 'Time the purge became owed.';
COMMENT ON COLUMN copyright_notice_cache_purge_work_items.updated_at IS 'Last attempt transition time.';
