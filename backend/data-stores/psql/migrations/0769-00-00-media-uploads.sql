CREATE TABLE media_uploads (
  id uuid DEFAULT uuidv7() CONSTRAINT pk_media_uploads PRIMARY KEY,
  user_id uuid CONSTRAINT fk_media_uploads__user REFERENCES users(id) ON DELETE SET NULL,
  content_type text NOT NULL CONSTRAINT chk_media_uploads__type
    CHECK (content_type IN ('video/mp4', 'video/quicktime', 'audio/mpeg', 'audio/mp4', 'audio/wav')),
  content_length integer NOT NULL CONSTRAINT chk_media_uploads__length
    CHECK (content_length BETWEEN 1 AND 1073741824),
  status text NOT NULL DEFAULT 'pending' CONSTRAINT chk_media_uploads__status
    CHECK (status IN ('pending', 'processing', 'complete', 'failed', 'deleted')),
  sha256 bytea,
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  next_attempt_at timestamptz DEFAULT (CURRENT_TIMESTAMP + interval '1 hour'),
  CONSTRAINT chk_media_uploads__digest CHECK ((status = 'complete') = (sha256 IS NOT NULL))
);

CREATE INDEX idx_media_uploads__user_id__id ON media_uploads (user_id, id);
CREATE INDEX idx_media_uploads__due ON media_uploads (next_attempt_at, id)
  WHERE next_attempt_at IS NOT NULL;
CREATE INDEX idx_media_uploads__orphan ON media_uploads (id) WHERE user_id IS NULL;
