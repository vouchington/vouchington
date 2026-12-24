CREATE TABLE IF NOT EXISTS community_ban_reconciliations (
  id UUID DEFAULT uuidv7() CONSTRAINT community_ban_reconciliations_pkey PRIMARY KEY,
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  community_id UUID NOT NULL REFERENCES communities ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users ON DELETE CASCADE
) PARTITION BY RANGE (id);

CREATE TABLE IF NOT EXISTS community_ban_reconciliations_default
  PARTITION OF community_ban_reconciliations DEFAULT;

CREATE INDEX IF NOT EXISTS idx_community_ban_reconciliations__community_id
  ON community_ban_reconciliations (community_id);
CREATE INDEX IF NOT EXISTS idx_community_ban_reconciliations__user_id
  ON community_ban_reconciliations (user_id);

COMMENT ON TABLE community_ban_reconciliations IS 'Transactional outbox for community ban enforcement. Each row records a reconciliation that must survive the originating request; the dedicated worker deletes the row in the statement that checks and removes the membership, or, when agent prompt cleanup is owed, after that job is admitted.';
COMMENT ON COLUMN community_ban_reconciliations.id IS 'Identity of one reconciliation event.';
COMMENT ON COLUMN community_ban_reconciliations.created_at IS 'When the event identity was created.';
COMMENT ON COLUMN community_ban_reconciliations.community_id IS 'Community to reconcile.';
COMMENT ON COLUMN community_ban_reconciliations.user_id IS 'User whose membership is reconciled.';
