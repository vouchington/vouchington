CREATE TABLE IF NOT EXISTS post_proofs (
  post_id uuid PRIMARY KEY REFERENCES posts (id) ON DELETE CASCADE,
  id uuid NOT NULL UNIQUE DEFAULT uuidv7(),
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  review_token uuid NOT NULL DEFAULT uuidv7(),
  content_ciphertext text NOT NULL CHECK (char_length(content_ciphertext) BETWEEN 1 AND 1900000),
  verified_by_id uuid REFERENCES retained_user_identities (id) ON DELETE RESTRICT,
  verified_at timestamptz,
  CHECK ((verified_by_id IS NULL) = (verified_at IS NULL))
);

CREATE INDEX IF NOT EXISTS idx_post_proofs__verified_by_id
  ON post_proofs (verified_by_id) WHERE verified_by_id IS NOT NULL;

COMMENT ON TABLE post_proofs IS 'Private encrypted post evidence. Post deletion or author removal deletes the evidence unless an open legal hold preserves it.';
COMMENT ON COLUMN post_proofs.post_id IS 'Post that owns the private evidence.';
COMMENT ON COLUMN post_proofs.review_token IS 'Verification target for this attachment and the current proof-backed post fields.';
COMMENT ON COLUMN post_proofs.content_ciphertext IS 'Administrator-only encrypted file content. Never project this column into a post, media, notification or moderation report response.';
COMMENT ON COLUMN post_proofs.verified_by_id IS 'Retained identity of the administrator who verified this attachment.';
COMMENT ON COLUMN post_proofs.verified_at IS 'When an administrator verified this attachment.';

CREATE TABLE IF NOT EXISTS post_proof_legal_holds (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  post_id uuid NOT NULL REFERENCES retained_post_identities (id) ON DELETE RESTRICT,
  case_reference text NOT NULL CHECK (char_length(btrim(case_reference)) BETWEEN 1 AND 500),
  placed_by_id uuid NOT NULL REFERENCES retained_user_identities (id) ON DELETE RESTRICT,
  released_at timestamptz,
  released_by_id uuid REFERENCES retained_user_identities (id) ON DELETE RESTRICT,
  CHECK ((released_at IS NULL) = (released_by_id IS NULL))
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_post_proof_legal_holds__open
  ON post_proof_legal_holds (post_id) WHERE released_at IS NULL;
CREATE INDEX IF NOT EXISTS idx_post_proof_legal_holds__released_retention
  ON post_proof_legal_holds (released_at, id) WHERE released_at IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_post_proof_legal_holds__post_id
  ON post_proof_legal_holds (post_id);
CREATE INDEX IF NOT EXISTS idx_post_proof_legal_holds__placed_by_id
  ON post_proof_legal_holds (placed_by_id);
CREATE INDEX IF NOT EXISTS idx_post_proof_legal_holds__released_by_id
  ON post_proof_legal_holds (released_by_id) WHERE released_by_id IS NOT NULL;

COMMENT ON TABLE post_proof_legal_holds IS 'Post-scoped evidence preservation. Open holds remain until released; released records are retained for the configured post proof hold retention period, default seven years after release.';
COMMENT ON COLUMN post_proof_legal_holds.case_reference IS 'Administrator-provided legal matter reference.';
COMMENT ON COLUMN post_proof_legal_holds.post_id IS 'Post protected from deletion or removal of proof.';
COMMENT ON COLUMN post_proof_legal_holds.placed_by_id IS 'Retained identity of the administrator who placed the hold.';
COMMENT ON COLUMN post_proof_legal_holds.released_at IS 'Release time. An open hold has no release time.';
COMMENT ON COLUMN post_proof_legal_holds.released_by_id IS 'Retained identity of the administrator who released the hold.';

CREATE OR REPLACE FUNCTION fn_project_post_proof_deletion()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM post_proof_legal_holds WHERE post_id = OLD.id AND released_at IS NULL
  ) THEN
    RAISE EXCEPTION 'Post is under legal hold'
      USING ERRCODE = 'check_violation', CONSTRAINT = 'post_proof_legal_hold';
  END IF;
  IF TG_OP = 'UPDATE' THEN
    DELETE FROM post_proofs WHERE post_id = OLD.id;
    RETURN NEW;
  END IF;
  RETURN OLD;
END;
$$;

CREATE OR REPLACE TRIGGER trigger_preserve_held_post_proof_on_delete
BEFORE DELETE ON posts
FOR EACH ROW EXECUTE FUNCTION fn_project_post_proof_deletion();

CREATE OR REPLACE TRIGGER trigger_preserve_held_post_proof_on_soft_delete
BEFORE UPDATE OF deleted_at ON posts
FOR EACH ROW
WHEN (OLD.deleted_at IS NULL AND NEW.deleted_at IS NOT NULL)
EXECUTE FUNCTION fn_project_post_proof_deletion();
