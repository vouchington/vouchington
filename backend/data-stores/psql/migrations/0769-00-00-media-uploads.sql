CREATE TYPE media_upload_statuses AS ENUM ('pending', 'processing', 'complete', 'failed', 'deleted');
CREATE TYPE media_upload_content_types AS ENUM ('video/mp4', 'video/quicktime', 'audio/mpeg', 'audio/mp4', 'audio/wav');

CREATE TABLE media_uploads (
  id uuid DEFAULT uuidv7() CONSTRAINT pk_media_uploads PRIMARY KEY,
  user_id uuid CONSTRAINT fk_media_uploads__user REFERENCES users(id) ON DELETE SET NULL,
  content_type media_upload_content_types NOT NULL,
  content_length integer NOT NULL CONSTRAINT chk_media_uploads__length
    CHECK (content_length BETWEEN 1 AND 1073741824),
  status media_upload_statuses NOT NULL DEFAULT 'pending',
  sha256 bytea,
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  next_attempt_at timestamptz DEFAULT (CURRENT_TIMESTAMP + interval '1 hour'),
  CONSTRAINT chk_media_uploads__digest CHECK ((status = 'complete') = (sha256 IS NOT NULL))
);

CREATE INDEX idx_media_uploads__user_id__id ON media_uploads (user_id, id);
CREATE INDEX idx_media_uploads__due ON media_uploads (next_attempt_at, id)
  WHERE next_attempt_at IS NOT NULL;
CREATE INDEX idx_media_uploads__orphan ON media_uploads (id) WHERE user_id IS NULL;

COMMENT ON TABLE media_uploads IS 'Private audio and video grants and durable work for validation and removal.';
COMMENT ON COLUMN media_uploads.user_id IS 'Owner until account erasure detaches the object for deletion.';
COMMENT ON COLUMN media_uploads.content_type IS 'Declared media type bound to the signed PUT and checked against file bytes.';
COMMENT ON COLUMN media_uploads.content_length IS 'Exact number of bytes permitted by the signed PUT.';
COMMENT ON COLUMN media_uploads.status IS 'Upload lifecycle including deletion tombstones retained for quota accounting.';
COMMENT ON COLUMN media_uploads.sha256 IS 'Digest of validated original bytes, cleared at deletion.';
COMMENT ON COLUMN media_uploads.next_attempt_at IS 'Earliest sweep retry or expiry time, null after work completes.';
