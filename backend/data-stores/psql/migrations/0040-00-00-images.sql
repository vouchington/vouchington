-- Coalesced pre-launch domain baseline.
-- Merged from: 0003-00-00-images.sql, 0140-00-00-post-images.sql

-- ===================================================================-- 0003-00-00-images.sql
-- =====================================================================
CREATE TABLE IF NOT EXISTS images (
  id UUID PRIMARY KEY DEFAULT uuidv7(),

  created_by_id UUID NOT NULL REFERENCES retained_user_identities(id) ON DELETE RESTRICT,
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMPTZ,
  deleted_by_id UUID REFERENCES users ON DELETE SET NULL,
  deletion_post_cursor UUID,
  deletion_posts_completed_at TIMESTAMPTZ,

  -- image data
  data JSONB NOT NULL, -- raw sharp metadata,
  sha_256 BYTEA CONSTRAINT chk_images__sha_256_length CHECK (octet_length(sha_256) = 32), -- sha 256 sum of the image data
  CONSTRAINT uq_images__created_by_id_sha_256 UNIQUE (created_by_id, sha_256),

  -- upload lifecycle tracking
  s3_key TEXT NOT NULL,
  upload_started_at TIMESTAMPTZ,
  upload_promoted_at TIMESTAMPTZ,
  upload_completed_at TIMESTAMPTZ,
  upload_failed_at TIMESTAMPTZ,
  upload_error TEXT,
  upload_staged_at TIMESTAMPTZ,
  upload_source_deleted_at TIMESTAMPTZ,
  CONSTRAINT chk_images__completed_requires_sha_256 CHECK (upload_completed_at IS NULL OR sha_256 IS NOT NULL),

  CONSTRAINT chk_images__upload_lifecycle CHECK (
    (upload_started_at IS NOT NULL OR (upload_completed_at IS NULL AND upload_failed_at IS NULL))
    AND (upload_completed_at IS NULL OR upload_failed_at IS NULL)
    AND (upload_completed_at IS NULL OR upload_error IS NULL)
    AND (upload_failed_at IS NULL OR upload_error IS NOT NULL)
  ),

  openai_omni_moderation_results JSONB,
  is_flagged_by_openai_omni_moderation BOOLEAN,
  openai_omni_moderation_created_at TIMESTAMPTZ,
  flagged_hash_deletion_completed_at TIMESTAMPTZ,
  flagged_recovery_attempted_at TIMESTAMPTZ,

  quarantine_pending_at TIMESTAMPTZ, -- A sensitive-image transfer remains blocked until its permanent evidence copy succeeds.
  quarantined_at TIMESTAMPTZ, -- moderation-history-guard-allow: permanent evidence retention — quarantine is irreversible; no lifted_at needed
  quarantine_s3_key TEXT,

  gemini_embedding_2_embedding halfvec(1536),
  gemini_embedding_2_embedding_created_at TIMESTAMPTZ,
  CONSTRAINT fk_images__retained_image_identity
    FOREIGN KEY (id, created_by_id) REFERENCES retained_image_identities (id, created_by_id) ON DELETE RESTRICT
);

CREATE INDEX IF NOT EXISTS idx_images__sha_256_id
  ON images (sha_256, id)
  WHERE sha_256 IS NOT NULL;

CREATE TABLE IF NOT EXISTS image_storage_objects (
  id UUID CONSTRAINT pk_image_storage_objects PRIMARY KEY DEFAULT uuidv7(),
  sha_256 BYTEA NOT NULL
    CONSTRAINT chk_image_storage_objects__sha_256_length CHECK (octet_length(sha_256) = 32),
  s3_key TEXT NOT NULL
    CONSTRAINT uq_image_storage_objects__s3_key UNIQUE
    CONSTRAINT chk_image_storage_objects__s3_key_format
      CHECK (s3_key = encode(sha_256, 'hex') || '-' || id::text),
  retired_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL
);

CREATE UNIQUE INDEX IF NOT EXISTS uq_image_storage_objects__active_sha_256
  ON image_storage_objects (sha_256)
  WHERE retired_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_image_storage_objects__retired
  ON image_storage_objects (retired_at, id)
  WHERE retired_at IS NOT NULL;

COMMENT ON TABLE image_storage_objects IS 'Coordination root for shared content-addressed image objects in S3. At most one active row exists per hash; retired rows keep a never-reused key until their S3 object and renders are removed.
Retention window: Deleted once the S3 object and its renders are removed after no live, processing, or quarantine-pending images row references it.
Retention owner: retireAndDeleteSharedImageStorage and cleanupAbandonedUploads (retiredStorage phase).';
COMMENT ON COLUMN image_storage_objects.id IS 'Unique identifier for this storage object generation; forms the immutable suffix of s3_key.';
COMMENT ON COLUMN image_storage_objects.sha_256 IS 'SHA-256 hash of the image file bytes stored under s3_key.';
COMMENT ON COLUMN image_storage_objects.s3_key IS 'Immutable, never-reused S3 object key in the images bucket (<sha256 hex>-<id>).';
COMMENT ON COLUMN image_storage_objects.retired_at IS 'When no live, processing, or quarantine-pending images row needed this object. NULL while active; non-null until S3 deletion completes and the row is removed.';
COMMENT ON COLUMN image_storage_objects.created_at IS 'Creation timestamp extracted from the UUIDv7 primary key.';

CREATE INDEX IF NOT EXISTS idx_images__deleted_by_id
  ON images (deleted_by_id) WHERE deleted_by_id IS NOT NULL;

CREATE OR REPLACE FUNCTION fn_register_retained_image_identity()
RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO retained_image_identities (id, created_by_id)
  VALUES (NEW.id, NEW.created_by_id)
  ON CONFLICT (id) DO NOTHING;
  IF NOT FOUND AND EXISTS (
    SELECT 1 FROM retained_image_identities
    WHERE id = NEW.id AND created_by_id <> NEW.created_by_id
  ) THEN
    RAISE EXCEPTION 'retained image uploader does not match the live image'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE TRIGGER trigger_register_retained_image_identity
BEFORE INSERT ON images
FOR EACH ROW EXECUTE FUNCTION fn_register_retained_image_identity();

CREATE OR REPLACE TRIGGER trigger_images_updated_at
BEFORE UPDATE ON images
FOR EACH ROW
EXECUTE FUNCTION fn_update_updated_at();

CREATE OR REPLACE TRIGGER trigger_images_guard_terminal_lifecycle
BEFORE UPDATE ON images
FOR EACH ROW
EXECUTE FUNCTION fn_reject_terminal_lifecycle('upload_completed_at', 'upload_failed_at');

-- Index for cleanup job to find in-flight uploads (upload_completed_at and upload_failed_at both null = pending or processing)
CREATE INDEX IF NOT EXISTS idx_images__upload_in_flight
ON images (id)
WHERE upload_completed_at IS NULL AND upload_failed_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_images__quarantine_pending
ON images (flagged_recovery_attempted_at NULLS FIRST, quarantine_pending_at, id)
WHERE quarantine_pending_at IS NOT NULL AND quarantined_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_images__flagged_hash_deletion_pending
ON images (flagged_recovery_attempted_at NULLS FIRST, openai_omni_moderation_created_at, id)
WHERE is_flagged_by_openai_omni_moderation IS TRUE
  AND flagged_hash_deletion_completed_at IS NULL
  AND sha_256 IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_images__gemini_embedding_2_embedding
ON images USING hnsw (gemini_embedding_2_embedding halfvec_cosine_ops)
WHERE gemini_embedding_2_embedding IS NOT NULL;

-- Add FK from users.profile_image_id to images (column defined in 0010)
ALTER TABLE users
ADD CONSTRAINT fk_users_profile_image_id FOREIGN KEY (profile_image_id) REFERENCES images(id) ON DELETE SET NULL NOT VALID;

ALTER TABLE users VALIDATE CONSTRAINT fk_users_profile_image_id;

CREATE INDEX IF NOT EXISTS idx_users__profile_image_id
ON users (profile_image_id)
WHERE profile_image_id IS NOT NULL;

COMMENT ON COLUMN users.profile_image_id IS 'The user''s profile image. NULL if no profile image is set.';

COMMENT ON TABLE images IS 'Uploaded images with S3 storage, metadata, and moderation results.';
COMMENT ON COLUMN images.created_by_id IS 'Original uploader, fixed to the retained image identity creator; a live matching account is separately required for upload authorization.';
COMMENT ON COLUMN images.data IS 'Raw sharp (image processing library) metadata as JSONB.';
COMMENT ON COLUMN images.sha_256 IS 'SHA-256 hash of the original image file bytes. NULL until completion freezes and hashes the staged upload.';
COMMENT ON COLUMN images.upload_staged_at IS 'When the private browser upload staging source was created.';
COMMENT ON COLUMN images.upload_source_deleted_at IS 'Durable evidence that the browser-writable source object was deleted. NULL keeps the source eligible for bounded reconciliation.';
COMMENT ON COLUMN images.s3_key IS 'S3 object key in the images bucket (images.id while pending upload; immutable content-addressed <sha256 hex>-<image_storage_objects.id> once hashed and shared across uploaders).';
COMMENT ON COLUMN images.upload_started_at IS 'When upload processing began (S3 object received and hash calculation started). NULL = pending.';
COMMENT ON COLUMN images.upload_promoted_at IS 'When the verified frozen upload was promoted to its immutable content-addressed S3 key (<sha256 hex>-<image_storage_objects.id>). NULL until promoted.';
COMMENT ON COLUMN images.upload_completed_at IS 'When upload processing finished successfully. NULL until complete.';
COMMENT ON COLUMN images.upload_failed_at IS 'When upload processing failed terminally. NULL until failed.';
COMMENT ON COLUMN images.upload_error IS 'Error message if upload processing failed.';
COMMENT ON COLUMN images.openai_omni_moderation_results IS 'Raw JSONB results from OpenAI omni moderation API.';
COMMENT ON COLUMN images.is_flagged_by_openai_omni_moderation IS 'Whether OpenAI moderation flagged this image.';
COMMENT ON COLUMN images.openai_omni_moderation_created_at IS 'When the moderation check was performed.';
COMMENT ON COLUMN images.flagged_hash_deletion_completed_at IS 'When all live copies sharing this flagged image hash finished being deleted; NULL keeps unfinished hashes eligible for bounded reconciliation.';
COMMENT ON COLUMN images.flagged_recovery_attempted_at IS 'When the recovery job last picked this image to finish its quarantine copy or flagged hash deletion, saved before the work starts. NULL means not tried yet, and those images go first.';
COMMENT ON COLUMN images.quarantine_pending_at IS 'When CSAM quarantine began. Pending images are unavailable until permanent copy and deletion complete.';
COMMENT ON COLUMN images.quarantined_at IS 'When the image was copied to the CSAM quarantine bucket. NULL until the permanent copy succeeds.';
COMMENT ON COLUMN images.quarantine_s3_key IS 'S3 key in the permanent quarantine bucket. NULL until the copy succeeds.';
COMMENT ON COLUMN images.gemini_embedding_2_embedding IS '1536-dimensional vector from Gemini Embedding 2 for the image.';
COMMENT ON COLUMN images.gemini_embedding_2_embedding_created_at IS 'When the image embedding was generated.';

-- Current indexes for fresh schema bootstrap.
CREATE INDEX IF NOT EXISTS idx_images__created_by_id
  ON images (created_by_id)
  WHERE created_by_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_images__staged_source_cleanup
  ON images (upload_staged_at, id)
  WHERE upload_staged_at IS NOT NULL
    AND upload_source_deleted_at IS NULL
    AND (deleted_at IS NULL OR deletion_posts_completed_at IS NOT NULL)
    AND (quarantine_pending_at IS NULL OR quarantined_at IS NOT NULL)
    AND (deleted_at IS NOT NULL OR upload_failed_at IS NOT NULL
      OR upload_completed_at IS NOT NULL
      OR (upload_started_at IS NOT NULL AND sha_256 IS NOT NULL
        AND upload_promoted_at IS NOT NULL));

CREATE INDEX IF NOT EXISTS idx_images__recoverable_uploads
  ON images (upload_staged_at, id)
  WHERE upload_staged_at IS NOT NULL AND deleted_at IS NULL
    AND upload_started_at IS NOT NULL AND upload_completed_at IS NULL
    AND upload_failed_at IS NULL AND sha_256 IS NOT NULL
    AND upload_promoted_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_images__abandoned_uploads
  ON images (upload_staged_at, id)
  WHERE upload_staged_at IS NOT NULL AND deleted_at IS NULL
    AND upload_completed_at IS NULL AND upload_failed_at IS NULL
    AND NOT (upload_started_at IS NOT NULL AND sha_256 IS NOT NULL
      AND upload_promoted_at IS NOT NULL);
COMMENT ON COLUMN images.deletion_post_cursor IS 'Opaque post-id keyset position committed atomically with image deletion post resets; never joined.';
COMMENT ON COLUMN images.deletion_posts_completed_at IS 'All image deletion post pages and their post-updated admissions completed; storage may now be deleted.';
CREATE INDEX IF NOT EXISTS idx_images__unfinished_deletion ON images (id)
WHERE deleted_at IS NOT NULL AND deletion_posts_completed_at IS NULL;
