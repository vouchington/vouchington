CREATE TYPE eval_key_providers AS ENUM ('anthropic','openai','gemini','openrouter');

CREATE TABLE eval_provider_keys (
  id UUID DEFAULT uuidv7() CONSTRAINT pk_eval_provider_keys PRIMARY KEY,
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  user_id UUID NOT NULL,
  provider eval_key_providers NOT NULL,
  ciphertext BYTEA NOT NULL CHECK (octet_length(ciphertext) > 32),
  kek_id TEXT NOT NULL,
  last_four TEXT NOT NULL CHECK (length(last_four) = 4),
  CONSTRAINT uq_eval_provider_keys__owner_provider UNIQUE (user_id, provider),
  CONSTRAINT fk_eval_provider_keys__owner FOREIGN KEY (user_id) REFERENCES users ON DELETE CASCADE
);

COMMENT ON TABLE eval_provider_keys IS 'One personal eval credential per user and provider until replacement, revocation or account deletion.';
COMMENT ON COLUMN eval_provider_keys.id IS 'Replacement changes the id so queued jobs cannot switch accounts.';
COMMENT ON COLUMN eval_provider_keys.user_id IS 'Only this user can select or revoke the credential.';
COMMENT ON COLUMN eval_provider_keys.provider IS 'Provider authenticated with the ciphertext.';
COMMENT ON COLUMN eval_provider_keys.ciphertext IS 'AES-256-GCM nonce, authentication tag and encrypted credential.';
COMMENT ON COLUMN eval_provider_keys.kek_id IS 'Identifier of the platform encryption key.';
COMMENT ON COLUMN eval_provider_keys.last_four IS 'Display suffix only.';
COMMENT ON COLUMN eval_provider_keys.created_at IS 'Time this provider credential was registered.';
