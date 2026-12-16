CREATE TABLE IF NOT EXISTS community_admission_claims (
  community_id UUID NOT NULL REFERENCES communities ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users ON DELETE CASCADE,
  CONSTRAINT community_admission_claims_pkey PRIMARY KEY (community_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_community_admission_claims__user_id
  ON community_admission_claims (user_id);

COMMENT ON TABLE community_admission_claims IS 'Transaction-local claims shared by community bans and admission writes. Each claim is inserted and deleted in the same transaction, so no rows survive commit.';
COMMENT ON COLUMN community_admission_claims.community_id IS 'Community in which the ban or admission is being decided.';
COMMENT ON COLUMN community_admission_claims.user_id IS 'User whose admission or ban is being decided.';
