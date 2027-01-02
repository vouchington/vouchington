CREATE TYPE media_upload_statuses AS ENUM ('pending', 'processing', 'complete', 'failed', 'deleted');
CREATE TYPE media_upload_content_types AS ENUM ('video/mp4', 'video/quicktime', 'audio/mpeg', 'audio/mp4', 'audio/wav');

CREATE TYPE media_upload_failure_reasons AS ENUM ('expired','conversion_failed','invalid_length','invalid_tracks','too_long','invalid_dimensions');

CREATE TABLE media_uploads (
  id uuid DEFAULT uuidv7() CONSTRAINT pk_media_uploads PRIMARY KEY,
  user_id uuid CONSTRAINT fk_media_uploads__user REFERENCES users(id) ON DELETE SET NULL,
  content_type media_upload_content_types NOT NULL,
  content_length integer NOT NULL CONSTRAINT chk_media_uploads__length
    CHECK (content_length BETWEEN 1 AND 1073741824),
  status media_upload_statuses NOT NULL DEFAULT 'pending',
  sha256 bytea,
  failure_reason media_upload_failure_reasons,
  submitted_at timestamptz,
  conversion_job_id text,
  duration_seconds integer CONSTRAINT chk_media_uploads__duration
    CHECK (duration_seconds IS NULL OR duration_seconds BETWEEN 1 AND 3600),
  transcript_segments jsonb,
  transcript_requested_at timestamptz,
  transcript_completed_at timestamptz,
  transcript_attempts integer NOT NULL DEFAULT 0 CONSTRAINT chk_media_uploads__transcript_attempts
    CHECK (transcript_attempts >= 0),
  moderation_results jsonb,
  moderation_requested_at timestamptz,
  moderation_completed_at timestamptz,
  moderation_flagged_at timestamptz,
  moderation_attempts integer NOT NULL DEFAULT 0 CONSTRAINT chk_media_uploads__moderation_attempts
    CHECK (moderation_attempts >= 0),
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  next_attempt_at timestamptz DEFAULT (CURRENT_TIMESTAMP + interval '1 hour'),
  CONSTRAINT chk_media_uploads__digest CHECK ((status = 'complete' OR (status='processing' AND submitted_at IS NOT NULL)) = (sha256 IS NOT NULL)),
  CONSTRAINT chk_media_uploads__transcript CHECK (
    (transcript_completed_at IS NULL) = (transcript_segments IS NULL)
    AND (transcript_completed_at IS NULL OR status = 'complete')
    AND (transcript_requested_at IS NULL OR status IN ('complete', 'deleted', 'failed'))
    AND (transcript_segments IS NULL OR (
      jsonb_typeof(transcript_segments) = 'array'
      AND jsonb_array_length(transcript_segments) <= 4000 -- media_transcript_segments
    ))
  ),
  CONSTRAINT chk_media_uploads__moderation CHECK (
    (moderation_completed_at IS NULL) = (moderation_results IS NULL)
    AND (moderation_completed_at IS NULL OR transcript_completed_at IS NOT NULL)
    AND (moderation_flagged_at IS NULL OR moderation_completed_at IS NOT NULL)
    AND (moderation_requested_at IS NULL OR status IN ('complete', 'deleted', 'failed'))
  )
);

CREATE INDEX idx_media_uploads__user_id__id ON media_uploads (user_id, id);
CREATE INDEX idx_media_uploads__sha256_id ON media_uploads (sha256, id)
  WHERE status = 'complete' AND user_id IS NOT NULL;
CREATE INDEX idx_media_uploads__due ON media_uploads (next_attempt_at, id)
  WHERE next_attempt_at IS NOT NULL;
CREATE INDEX idx_media_uploads__orphan ON media_uploads (id) WHERE user_id IS NULL;

CREATE TABLE media_transcript_paid_attempts (
  id uuid DEFAULT uuidv7() CONSTRAINT pk_media_transcript_paid_attempts PRIMARY KEY,
  user_id uuid CONSTRAINT fk_media_transcript_paid_attempts__user REFERENCES users(id) ON DELETE SET NULL,
  duration_seconds integer NOT NULL CONSTRAINT chk_media_transcript_paid_attempts__duration
    CHECK (duration_seconds BETWEEN 1 AND 3600),
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL
);

CREATE INDEX idx_media_transcript_paid_attempts__user_id__id
  ON media_transcript_paid_attempts (user_id, id)
  WHERE user_id IS NOT NULL;

COMMENT ON TABLE media_transcript_paid_attempts IS E'Paid transcription attempts read by the 24-hour spend cap.\nRetention window: 24 hours. Media upload recovery deletes older rows in bounded pages.\nRetention owner: recoverMediaUploads (retireTranscriptSpend).';
COMMENT ON COLUMN media_transcript_paid_attempts.user_id IS 'Owner charged for the attempt while the account exists. Account deletion clears it. The person cap filters this column. The overall cap sums duration_seconds and does not read it.';
COMMENT ON COLUMN media_transcript_paid_attempts.duration_seconds IS 'Upload duration charged for this paid attempt.';
COMMENT ON COLUMN media_transcript_paid_attempts.created_at IS 'UUIDv7 insert time of the paid attempt.';

COMMENT ON TABLE media_uploads IS 'Private audio and video grants and durable work for validation and removal.';
COMMENT ON COLUMN media_uploads.user_id IS 'Owner until account erasure detaches the object for deletion.';
COMMENT ON COLUMN media_uploads.content_type IS 'Declared media type bound to the signed PUT and checked against file bytes.';
COMMENT ON COLUMN media_uploads.content_length IS 'Exact number of bytes permitted by the signed PUT.';
COMMENT ON COLUMN media_uploads.status IS 'Upload lifecycle including deletion tombstones retained for quota accounting.';
COMMENT ON COLUMN media_uploads.sha256 IS 'Digest of validated original bytes, cleared on failure or deletion.';
COMMENT ON COLUMN media_uploads.next_attempt_at IS 'Earliest sweep retry or expiry time, null after work completes.';

-- The private bucket has no public edge projection. Each placement revision is
-- immediately authoritative for both uploads/<id> and derived/<id>/... .
CREATE FUNCTION fn_project_private_upload_decision() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO media_delivery_registry_records
    (placement_id, placement_revision, media_upload_id, desired_state, completed_at)
  SELECT NEW.id, NEW.revision, binding.media_upload_id,
    CASE WHEN NEW.copyright_withheld_at IS NULL AND NEW.retired_at IS NULL
      THEN 'allow' ELSE 'withheld' END::media_delivery_desired_states, CURRENT_TIMESTAMP
  FROM retained_image_placement_bindings binding
  WHERE binding.placement_id = NEW.id AND binding.media_upload_id = NEW.id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trigger_private_upload_decision
AFTER INSERT OR UPDATE ON media_placements
FOR EACH ROW EXECUTE FUNCTION fn_project_private_upload_decision();

-- Bind before the worker can claim a conversion. Delivery still requires
-- a complete upload and the current placement decision.
CREATE FUNCTION fn_register_processing_media_upload() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.status = 'processing' THEN RETURN NEW; END IF;
  INSERT INTO retained_media_upload_identities(id, created_by_id) VALUES (NEW.id, NEW.user_id);
  INSERT INTO retained_image_placement_bindings(placement_id, media_upload_id, binding_family)
    VALUES (NEW.id, NEW.id, 'upload');
  INSERT INTO media_placements(id) VALUES (NEW.id);
  RETURN NEW;
END;
$$;

CREATE TRIGGER trigger_bind_processing_media_upload
AFTER INSERT OR UPDATE OF status ON media_uploads
FOR EACH ROW WHEN (NEW.status = 'processing')
EXECUTE FUNCTION fn_register_processing_media_upload();

-- Never re-create the placement or reset its decision on a late completion.
CREATE FUNCTION fn_register_completed_media_upload() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO copyright_staydown_matches
    (copyright_staydown_entry_id, media_upload_id, uploaded_by_id, match_kind, hamming_distance)
  SELECT entry.id, NEW.id, NEW.user_id, 'exact', 0
  FROM copyright_staydown_entries entry
  JOIN copyright_restrictions restriction ON restriction.id = entry.copyright_restriction_id
  WHERE entry.media_upload_id IS NOT NULL AND entry.sha_256 = NEW.sha256
    AND restriction.lifted_at IS NULL;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trigger_match_completed_media_upload
AFTER UPDATE OF status ON media_uploads
FOR EACH ROW WHEN (NEW.status = 'complete' AND OLD.status = 'processing')
EXECUTE FUNCTION fn_register_completed_media_upload();

CREATE FUNCTION fn_update_retired_media_upload() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  UPDATE media_placements SET retired_at = CURRENT_TIMESTAMP, retirement_reason = 'asset_deleted',
    revision = revision + 1
  WHERE id = NEW.id AND retired_at IS NULL;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trigger_retire_media_upload
AFTER UPDATE OF status ON media_uploads
FOR EACH ROW WHEN (NEW.status IN ('failed', 'deleted') AND OLD.status IN ('processing', 'complete'))
EXECUTE FUNCTION fn_update_retired_media_upload();
COMMENT ON COLUMN media_uploads.failure_reason IS 'Bounded internal validation or conversion failure code.';
COMMENT ON COLUMN media_uploads.submitted_at IS 'One durable submission claim per upload, including uncertain provider responses.';
COMMENT ON COLUMN media_uploads.conversion_job_id IS 'MediaConvert job returned by submission or recovered from its event.';
COMMENT ON COLUMN media_uploads.duration_seconds IS 'Probed duration in whole seconds, used to charge transcription spend caps.';
COMMENT ON COLUMN media_uploads.transcript_segments IS 'Timestamped speech and on-screen text, replaced whole. Empty array means no speech or on-screen text.';
COMMENT ON COLUMN media_uploads.transcript_requested_at IS 'Ten-minute transcription lease. A failed attempt releases it so another attempt can claim the upload until the attempt limit.';
COMMENT ON COLUMN media_uploads.transcript_completed_at IS 'Set when a transcript, including an empty one, has been stored.';
COMMENT ON COLUMN media_uploads.transcript_attempts IS 'Paid transcription attempts started for this upload. A failure before the provider call does not increment it.';
COMMENT ON COLUMN media_uploads.moderation_results IS 'OpenAI moderation results for the transcript text and sampled frames. Replaced whole.';
COMMENT ON COLUMN media_uploads.moderation_requested_at IS 'Ten-minute moderation lease. A failed attempt releases it so another attempt can claim the upload until the attempt limit.';
COMMENT ON COLUMN media_uploads.moderation_completed_at IS 'Set when transcript text and sampled frames have finished the moderation check.';
COMMENT ON COLUMN media_uploads.moderation_flagged_at IS 'Set when moderation flagged the upload. A flagged upload stays unpublished.';
COMMENT ON COLUMN media_uploads.moderation_attempts IS 'Moderation attempts started for this upload.';
