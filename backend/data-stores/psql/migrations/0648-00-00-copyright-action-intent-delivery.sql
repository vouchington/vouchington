COMMENT ON COLUMN copyright_notice_action_work_items.state IS 'Durable media-delivery state: pending, worker-claimed, or terminal completed, stale, blocked, or failed.';
COMMENT ON COLUMN copyright_notice_action_work_items.attempt_count IS 'Bounded count of worker claims for this media-delivery saga.';
COMMENT ON COLUMN copyright_notice_action_work_items.leased_at IS 'Latest time a worker claimed the intent before rechecking and applying the placement transition.';
COMMENT ON COLUMN copyright_notice_action_work_items.completed_at_reason IS 'Terminal action-delivery outcome, retained with its completion timestamp.';
COMMENT ON COLUMN copyright_notice_action_work_items.failure_message IS 'Bounded staff-visible reason for a transient or terminal delivery failure.';
COMMENT ON COLUMN copyright_notice_action_work_items.available_at IS 'Earliest durable retry time after a retryable media-delivery failure.';

-- The registry is an application outbox, not a cache.  The edge function reads DynamoDB on every
-- request, while this table supplies exactly-once desired-state convergence across PostgreSQL and
-- AWS.  A tuple contains the placement revision and asset binding so an allowed placement can
-- never authorize another asset or a stale revision.
CREATE TYPE media_delivery_registry_change_types AS ENUM ('pending', 'claimed', 'completed', 'failed');
CREATE TABLE media_delivery_registry_records (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  placement_id uuid NOT NULL REFERENCES media_placements(id) ON DELETE RESTRICT,
  placement_revision integer NOT NULL CHECK (placement_revision >= 0),
  image_id uuid,
  media_upload_id uuid,
  CHECK (num_nonnulls(image_id, media_upload_id) = 1),
  FOREIGN KEY (media_upload_id, placement_id)
    REFERENCES retained_image_placement_bindings(media_upload_id, placement_id) ON DELETE RESTRICT,
  UNIQUE (media_upload_id, placement_id, placement_revision),
  desired_state media_delivery_desired_states NOT NULL CHECK (desired_state IN ('allow', 'withheld')),
  generation bigint NOT NULL DEFAULT 0 CHECK (generation >= 0),
  delivery_attempt_count integer NOT NULL DEFAULT 0 CHECK (delivery_attempt_count BETWEEN 0 AND 5),
  claimed_at timestamptz,
  projected_at timestamptz,
  invalidated_at timestamptz,
  completed_at timestamptz,
  failed_at timestamptz,
  state media_delivery_registry_change_types GENERATED ALWAYS AS (
    CASE WHEN failed_at IS NOT NULL THEN 'failed'::media_delivery_registry_change_types
         WHEN completed_at IS NOT NULL THEN 'completed'::media_delivery_registry_change_types
         WHEN claimed_at IS NOT NULL THEN 'claimed'::media_delivery_registry_change_types
         ELSE 'pending'::media_delivery_registry_change_types END
  ) STORED,
  failure_message text CHECK (failure_message IS NULL OR char_length(failure_message) BETWEEN 1 AND 4096),
  next_attempt_at timestamptz,
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (placement_id, placement_revision, image_id),
  CHECK (num_nonnulls(completed_at, failed_at) <= 1),
  CONSTRAINT fk_media_delivery_registry_records__retained_image_binding
    FOREIGN KEY (placement_id, image_id)
    REFERENCES retained_image_placement_bindings (placement_id, image_id)
    ON DELETE RESTRICT
);

CREATE TABLE media_delivery_registry_projection_work_items (
  media_delivery_registry_record_id uuid PRIMARY KEY REFERENCES media_delivery_registry_records(id) ON DELETE CASCADE,
  generation bigint NOT NULL CHECK (generation >= 0),
  failed_change_id uuid,
  lease_token uuid,
  leased_at timestamptz,
  lease_expires_at timestamptz,
  attempt_count integer NOT NULL DEFAULT 0 CHECK (attempt_count BETWEEN 0 AND 5),
  available_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  CHECK (failed_change_id IS NULL OR lease_token IS NULL),
  CHECK ((lease_token IS NULL AND leased_at IS NULL AND lease_expires_at IS NULL)
    OR (lease_token IS NOT NULL AND leased_at IS NOT NULL AND lease_expires_at > leased_at))
);
CREATE INDEX idx_media_delivery_registry_projection_work_items__available
  ON media_delivery_registry_projection_work_items(available_at, media_delivery_registry_record_id) WHERE lease_token IS NULL AND failed_change_id IS NULL;
CREATE INDEX idx_media_delivery_registry_projection_work_items__expired
  ON media_delivery_registry_projection_work_items(lease_expires_at, media_delivery_registry_record_id) WHERE lease_token IS NOT NULL AND failed_change_id IS NULL;
CREATE INDEX idx_media_delivery_registry_projection_work_items__failed
  ON media_delivery_registry_projection_work_items(media_delivery_registry_record_id)
  WHERE failed_change_id IS NOT NULL;
COMMENT ON TABLE media_delivery_registry_projection_work_items IS 'Current-generation projection ownership and failed replay membership.';
COMMENT ON COLUMN media_delivery_registry_projection_work_items.failed_change_id IS 'Exact failed transition identity for operator replay. The work item remains replayable after its audit event expires.';
COMMENT ON COLUMN media_delivery_registry_projection_work_items.media_delivery_registry_record_id IS 'Retained delivery authority being projected.';
COMMENT ON COLUMN media_delivery_registry_projection_work_items.generation IS 'Current nontransactional edge authority generation.';
COMMENT ON COLUMN media_delivery_registry_projection_work_items.lease_token IS 'Opaque worker ownership token, never an entity reference.';
COMMENT ON COLUMN media_delivery_registry_projection_work_items.leased_at IS 'Database time the current lease began.';
COMMENT ON COLUMN media_delivery_registry_projection_work_items.lease_expires_at IS 'Deadline after which the owner cannot publish or finalize.';
COMMENT ON COLUMN media_delivery_registry_projection_work_items.attempt_count IS 'Claims in this projection generation or explicit replay cycle.';
COMMENT ON COLUMN media_delivery_registry_projection_work_items.available_at IS 'Earliest time an idle projection can be claimed.';

CREATE TABLE media_delivery_registry_changes (
  id uuid PRIMARY KEY DEFAULT uuidv7(),
  media_delivery_registry_record_id uuid NOT NULL REFERENCES media_delivery_registry_records(id) ON DELETE RESTRICT,
  generation bigint NOT NULL CHECK (generation >= 0),
  change_type media_delivery_registry_change_types NOT NULL,
  desired_state media_delivery_desired_states NOT NULL CHECK (desired_state IN ('allow', 'withheld')),
  changed_by_id uuid REFERENCES retained_user_identities(id) ON DELETE RESTRICT,
  delivery_attempt_count integer NOT NULL DEFAULT 0 CHECK (delivery_attempt_count BETWEEN 0 AND 5),
  claimed_at timestamptz,
  projected_at timestamptz,
  invalidated_at timestamptz,
  completed_at timestamptz,
  failure_message text CHECK (failure_message IS NULL OR char_length(failure_message) BETWEEN 1 AND 4096),
  next_attempt_at timestamptz,
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  CHECK ((change_type = 'pending' AND claimed_at IS NULL AND completed_at IS NULL)
    OR (change_type = 'claimed' AND claimed_at IS NOT NULL AND completed_at IS NULL)
    OR (change_type IN ('completed', 'failed') AND completed_at IS NOT NULL))
);
CREATE INDEX idx_media_delivery_registry_changes__latest ON media_delivery_registry_changes(media_delivery_registry_record_id, id DESC);
CREATE INDEX idx_media_delivery_registry_changes__retention ON media_delivery_registry_changes(id)
  WHERE NOT (change_type = 'completed' AND desired_state = 'withheld');
CREATE INDEX idx_media_delivery_registry_changes__actor ON media_delivery_registry_changes(changed_by_id) WHERE changed_by_id IS NOT NULL;
CREATE FUNCTION fn_reject_media_delivery_registry_change_retention() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE cutoff_id uuid; cutoff_at timestamptz;
BEGIN
  IF TG_OP = 'DELETE' THEN
    cutoff_id := NULLIF(current_setting('app.media_delivery_retention_cutoff_id', TRUE), '')::uuid;
    cutoff_at := NULLIF(current_setting('app.media_delivery_retention_cutoff_at', TRUE), '')::timestamptz;
    IF cutoff_id IS NOT NULL AND OLD.id < cutoff_id
      AND cutoff_at IS NOT NULL
      AND (OLD.completed_at IS NULL OR OLD.completed_at < cutoff_at)
      AND NOT (OLD.change_type = 'completed' AND OLD.desired_state = 'withheld') THEN
      RETURN OLD;
    END IF;
  END IF;
  RAISE EXCEPTION 'media delivery registry changes are immutable outside eligible retention';
END;
$$;
COMMENT ON FUNCTION fn_reject_media_delivery_registry_change_retention() IS 'Allows only aged transition deletes in the retention transaction; updates always fail.';
CREATE TRIGGER trigger_media_delivery_registry_changes_immutable BEFORE UPDATE OR DELETE ON media_delivery_registry_changes
FOR EACH ROW EXECUTE FUNCTION fn_reject_media_delivery_registry_change_retention();

CREATE TABLE media_delivery_change_retention_cursors (
  is_singleton BOOLEAN PRIMARY KEY DEFAULT TRUE CHECK (is_singleton),
  cursor_change_id UUID,
  sweep_upper_bound_change_id UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK (cursor_change_id IS NULL OR sweep_upper_bound_change_id IS NOT NULL)
);
CREATE OR REPLACE TRIGGER trigger_media_delivery_change_retention_cursors_updated_at
BEFORE UPDATE ON media_delivery_change_retention_cursors
FOR EACH ROW EXECUTE FUNCTION fn_update_updated_at();
COMMENT ON TABLE media_delivery_change_retention_cursors IS 'Singleton raw UUIDv7 scan position for aged delivery transition retention.';
COMMENT ON COLUMN media_delivery_change_retention_cursors.is_singleton IS 'Allows one delivery-transition retention sweep position.';
COMMENT ON COLUMN media_delivery_change_retention_cursors.cursor_change_id IS 'Last scanned transition identity, including protected rows.';
COMMENT ON COLUMN media_delivery_change_retention_cursors.sweep_upper_bound_change_id IS 'Frozen exclusive UUIDv7 age bound for the current sweep.';
COMMENT ON COLUMN media_delivery_change_retention_cursors.updated_at IS 'Last cursor transition time.';
CREATE TRIGGER trigger_media_delivery_registry_changes_actor BEFORE INSERT ON media_delivery_registry_changes
FOR EACH ROW EXECUTE FUNCTION fn_ensure_retained_actor_identity('changed_by_id');
CREATE FUNCTION fn_update_media_delivery_change_authority() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE current_generation bigint; current_desired_state media_delivery_desired_states;
BEGIN
  -- lock-reason: prevents: admitting delivery history for a superseded generation; writer: reconcileUnauthorizedMediaDeliveryRecord advances media_delivery_registry_records.
  -- no-mistakes-disable-next-line postgres-lock-written-rows-only: fn_project_media_delivery_projection updates this row by ID alone, so an unlocked stale insert could mark a newer withheld generation complete or move its work back to the old one.
  SELECT generation, desired_state INTO current_generation, current_desired_state FROM media_delivery_registry_records
    WHERE id = NEW.media_delivery_registry_record_id FOR NO KEY UPDATE;
  IF current_generation IS DISTINCT FROM NEW.generation THEN RETURN NULL; END IF;
  NEW.desired_state := current_desired_state;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trigger_media_delivery_registry_changes_generation BEFORE INSERT ON media_delivery_registry_changes
FOR EACH ROW EXECUTE FUNCTION fn_update_media_delivery_change_authority();

CREATE FUNCTION fn_project_media_delivery_projection() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- The BEFORE trigger retains the authority lock and rejects stale generations.
  -- Accepted transitions advance current state in that lock order, never UUID order.
  UPDATE media_delivery_registry_records SET
    delivery_attempt_count = NEW.delivery_attempt_count,
    claimed_at = NEW.claimed_at, projected_at = NEW.projected_at, invalidated_at = NEW.invalidated_at,
    completed_at = CASE WHEN NEW.change_type = 'completed' THEN NEW.completed_at END,
    failed_at = CASE WHEN NEW.change_type = 'failed' THEN NEW.completed_at END,
    failure_message = NEW.failure_message, next_attempt_at = NEW.next_attempt_at
    WHERE id = NEW.media_delivery_registry_record_id;
  IF NEW.change_type = 'pending' THEN
    INSERT INTO media_delivery_registry_projection_work_items(media_delivery_registry_record_id, generation, attempt_count, available_at)
      VALUES (NEW.media_delivery_registry_record_id, NEW.generation, NEW.delivery_attempt_count, COALESCE(NEW.next_attempt_at, clock_timestamp()))
    ON CONFLICT (media_delivery_registry_record_id) DO UPDATE SET generation = EXCLUDED.generation,
      lease_token = NULL, leased_at = NULL, lease_expires_at = NULL,
      attempt_count = EXCLUDED.attempt_count, available_at = EXCLUDED.available_at, failed_change_id = NULL
    WHERE media_delivery_registry_projection_work_items.generation <> EXCLUDED.generation
      OR media_delivery_registry_projection_work_items.lease_token IS NULL;
  ELSIF NEW.change_type = 'failed' THEN
    INSERT INTO media_delivery_registry_projection_work_items
      (media_delivery_registry_record_id, generation, failed_change_id, attempt_count, available_at)
    VALUES (NEW.media_delivery_registry_record_id, NEW.generation, NEW.id,
      NEW.delivery_attempt_count, clock_timestamp())
    ON CONFLICT (media_delivery_registry_record_id) DO UPDATE SET
      generation = EXCLUDED.generation, failed_change_id = EXCLUDED.failed_change_id,
      lease_token = NULL, leased_at = NULL, lease_expires_at = NULL,
      attempt_count = EXCLUDED.attempt_count, available_at = EXCLUDED.available_at;
  ELSIF NEW.change_type = 'claimed' THEN
    UPDATE media_delivery_registry_projection_work_items SET failed_change_id = NULL
      WHERE media_delivery_registry_record_id = NEW.media_delivery_registry_record_id
        AND generation = NEW.generation AND failed_change_id IS NOT NULL;
  ELSIF NEW.change_type = 'completed' THEN
    DELETE FROM media_delivery_registry_projection_work_items
      WHERE media_delivery_registry_record_id = NEW.media_delivery_registry_record_id AND generation = NEW.generation;
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trigger_media_delivery_projection_schedule AFTER INSERT ON media_delivery_registry_changes
FOR EACH ROW EXECUTE FUNCTION fn_project_media_delivery_projection();

CREATE VIEW view_media_delivery_registry_current_records AS
SELECT record.id AS media_delivery_registry_record_id,
  CASE WHEN record.media_upload_id IS NOT NULL THEN concat('media-upload:', record.media_upload_id)
    ELSE concat('image-placement:', record.placement_id, ':', record.placement_revision, ':', record.image_id) END AS delivery_key,
  record.placement_id, record.placement_revision, record.image_id, record.media_upload_id,
  image.s3_key,
  record.desired_state, record.generation, record.created_at, record.updated_at,
  record.state::text AS state, record.delivery_attempt_count, record.claimed_at, record.projected_at,
  record.invalidated_at, COALESCE(record.completed_at, record.failed_at) AS completed_at,
  record.failure_message, record.next_attempt_at
FROM media_delivery_registry_records record
LEFT JOIN images image ON image.id = record.image_id;
COMMENT ON TABLE media_delivery_registry_changes IS 'Append-only edge delivery audit transitions. Delivery progress is stored on the live registry record.
Retention window: Transitions older than 90 days by id, and a completed one only once it completed more than 90 days ago. Completed withheld transitions never expire here, and a transition is kept while its placement party has an open legal preservation hold or one released within 90 days.
Retention owner: runDataRetentionCleanup, media delivery change cleanup (cleanupOldMediaDeliveryChanges)';
COMMENT ON VIEW view_media_delivery_registry_current_records IS 'Current edge authority and delivery progress for each exact placement revision.';
COMMENT ON COLUMN media_delivery_registry_changes.media_delivery_registry_record_id IS 'Retained delivery authority whose transition this records.';
COMMENT ON COLUMN media_delivery_registry_changes.generation IS 'Nontransactional authority generation fencing stale acknowledgements.';
COMMENT ON COLUMN media_delivery_registry_changes.desired_state IS 'Exact edge state selected by this authority generation, retained after later changes and republishing.';
COMMENT ON COLUMN media_delivery_registry_changes.change_type IS 'Typed edge-delivery transition.';
COMMENT ON COLUMN media_delivery_registry_changes.changed_by_id IS 'Retained operator identity, or null for system delivery work.';
COMMENT ON COLUMN media_delivery_registry_changes.delivery_attempt_count IS 'Number of claims already made in this authority generation.';
COMMENT ON COLUMN media_delivery_registry_changes.claimed_at IS 'Worker claim represented by this transition.';
COMMENT ON COLUMN media_delivery_registry_changes.projected_at IS 'Successful edge publication time for this transition.';
COMMENT ON COLUMN media_delivery_registry_changes.invalidated_at IS 'Successful edge invalidation time for this transition.';
COMMENT ON COLUMN media_delivery_registry_changes.completed_at IS 'Terminal delivery outcome time for this transition.';
COMMENT ON COLUMN media_delivery_registry_changes.failure_message IS 'Bounded delivery diagnostic.';
COMMENT ON COLUMN media_delivery_registry_changes.next_attempt_at IS 'Earliest retry time for this pending transition.';

ALTER TABLE copyright_notice_lifecycle_changes
  ADD CONSTRAINT copyright_lifecycle_event_media_registry_fk
  FOREIGN KEY (media_delivery_registry_record_id)
  REFERENCES media_delivery_registry_records(id) ON DELETE RESTRICT NOT VALID;
ALTER TABLE copyright_notice_lifecycle_changes
  VALIDATE CONSTRAINT copyright_lifecycle_event_media_registry_fk;

CREATE SEQUENCE media_delivery_registry_generation_sequence AS bigint;

CREATE OR REPLACE FUNCTION fn_update_media_delivery_registry_generation()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT'
    OR NEW.desired_state IS DISTINCT FROM OLD.desired_state
    OR NEW.generation IS DISTINCT FROM OLD.generation THEN
    NEW.generation := nextval('media_delivery_registry_generation_sequence');
  ELSE
    NEW.generation := OLD.generation;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER trigger_media_delivery_registry_records_generation
BEFORE INSERT OR UPDATE ON media_delivery_registry_records
FOR EACH ROW EXECUTE FUNCTION fn_update_media_delivery_registry_generation();

COMMENT ON COLUMN media_delivery_registry_records.generation IS
  'Database-assigned, nontransactional monotonic edge authority generation. It advances for a new record, effective desired-state change, or explicit republish, so a rolled-back prepublication cannot be reused.';

-- Repair ownership probes constrain the image and the already bounded registry keys.
CREATE INDEX idx_media_delivery_registry_records__image
  ON media_delivery_registry_records (image_id, id);
COMMENT ON INDEX idx_media_delivery_registry_records__image IS
  'Serves image ownership lookups within the bounded registry keys selected for repair.';

CREATE TRIGGER trigger_media_delivery_registry_records_updated_at
BEFORE UPDATE ON media_delivery_registry_records
FOR EACH ROW EXECUTE FUNCTION fn_update_updated_at();

COMMENT ON TABLE media_delivery_registry_records IS 'Durable delivery decisions for image placements and private uploads. Only images publish edge transitions.';
COMMENT ON COLUMN media_delivery_registry_records.id IS 'Stable retained delivery authority identity for an exact placement revision and image or private upload binding.';
COMMENT ON COLUMN media_delivery_registry_records.placement_id IS 'Typed placement authority; never inferred from image existence.';
COMMENT ON COLUMN media_delivery_registry_records.placement_revision IS 'Exact placement revision required by a placement route; stale revisions are independently withheld.';
COMMENT ON COLUMN media_delivery_registry_records.media_upload_id IS 'Private upload whose original and derived prefix share a single decision.';
COMMENT ON COLUMN media_delivery_registry_records.image_id IS 'Immutable image bound to the public placement, null for private uploads.';
COMMENT ON COLUMN media_delivery_registry_records.desired_state IS 'Current delivery decision. Images publish this state to the edge. Private uploads enforce it on the primary database.';
COMMENT ON COLUMN media_delivery_registry_records.state IS 'Delivery state derived from the current generation timestamps.';
COMMENT ON COLUMN media_delivery_registry_records.delivery_attempt_count IS 'Claims made in this generation or explicit replay cycle.';
COMMENT ON COLUMN media_delivery_registry_records.claimed_at IS 'Claim time on the current transition.';
COMMENT ON COLUMN media_delivery_registry_records.projected_at IS 'Successful edge publication time on the current transition.';
COMMENT ON COLUMN media_delivery_registry_records.invalidated_at IS 'Successful edge invalidation time on the current transition.';
COMMENT ON COLUMN media_delivery_registry_records.completed_at IS 'Successful completion time on the current transition.';
COMMENT ON COLUMN media_delivery_registry_records.failed_at IS 'Terminal failure time on the current transition.';
COMMENT ON COLUMN media_delivery_registry_records.failure_message IS 'Bounded diagnostic for the current transition.';
COMMENT ON COLUMN media_delivery_registry_records.next_attempt_at IS 'Earliest retry time on the current pending transition.';

CREATE FUNCTION fn_create_media_delivery_generation_change() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Private uploads are read directly from the primary and never go to the image edge.
  IF NEW.media_upload_id IS NOT NULL THEN RETURN NEW; END IF;
  IF TG_OP = 'INSERT' OR NEW.generation IS DISTINCT FROM OLD.generation THEN
    INSERT INTO media_delivery_registry_changes(media_delivery_registry_record_id, generation, change_type)
      VALUES (NEW.id, NEW.generation, 'pending');
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trigger_media_delivery_registry_records_new_generation AFTER INSERT OR UPDATE ON media_delivery_registry_records
FOR EACH ROW EXECUTE FUNCTION fn_create_media_delivery_generation_change();
