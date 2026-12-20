-- Coalesced pre-launch domain baseline.
-- Merged from: 0225-00-00-vote-integrity.sql

-- ==========================================================================
-- 0225-00-00-vote-integrity.sql
-- ============================================================================

-- User agent tracking and ballot retention bookkeeping.

-- ============================================================================
-- User Agent Strings
-- ============================================================================

CREATE TABLE IF NOT EXISTS user_agent_strings (
  id UUID DEFAULT uuidv7() PRIMARY KEY,
  user_agent TEXT NOT NULL,
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  CONSTRAINT uq_user_agent_strings__user_agent UNIQUE (user_agent),
  CHECK (TRIM(user_agent) = user_agent),
  CHECK (LENGTH(user_agent) <= 1024)
);

COMMENT ON TABLE user_agent_strings IS 'Deduplicated lookup table for browser user-agent strings shared by sessions and votes; rows referenced by neither are removed by bounded cleanup. Empty string represents an unknown session user agent.';
COMMENT ON COLUMN user_agent_strings.user_agent IS 'The full user agent string, unique and trimmed.';

-- A candidate is created with each lookup row and recreated when a session or retention-deleted ballot
-- stops referencing it. The cleanup retires candidates that still have references; later release requeues them.
CREATE TABLE IF NOT EXISTS user_agent_string_cleanup_candidates (
  user_agent_string_id UUID PRIMARY KEY REFERENCES user_agent_strings ON DELETE CASCADE
);
COMMENT ON TABLE user_agent_string_cleanup_candidates IS 'Indexed bounded orphan checks for new user-agent strings and strings released by sessions or deleted ballots.';
COMMENT ON COLUMN user_agent_string_cleanup_candidates.user_agent_string_id IS 'User-agent lookup row awaiting an orphan check; removed after a completed check.';

CREATE OR REPLACE FUNCTION fn_register_new_user_agent_string_cleanup_candidate()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  INSERT INTO user_agent_string_cleanup_candidates (user_agent_string_id)
  VALUES (NEW.id) ON CONFLICT DO NOTHING;
  RETURN NEW;
END $$;

CREATE OR REPLACE FUNCTION fn_register_released_user_agent_string_cleanup_candidate()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.user_agent_string_id IS NULL THEN
    RETURN NULL;
  END IF;
  IF TG_OP = 'UPDATE' THEN
    IF OLD.user_agent_string_id IS NOT DISTINCT FROM NEW.user_agent_string_id THEN
      RETURN NULL;
    END IF;
  END IF;
  -- lock-reason: prevents: cleanup consuming the only orphan candidate while a session or ballot release is uncommitted.
  -- Writer: cleanupOrphanedUserAgentStrings processes user_agent_string_cleanup_candidates.
  -- no-mistakes-disable-next-line postgres-lock-written-rows-only: Session replacement or deletion and ballot deletion must keep cleanupOrphanedUserAgentStrings from consuming the only candidate before release commits.
  PERFORM 1 FROM user_agent_strings
  WHERE id = OLD.user_agent_string_id FOR KEY SHARE;
  INSERT INTO user_agent_string_cleanup_candidates (user_agent_string_id)
  VALUES (OLD.user_agent_string_id) ON CONFLICT DO NOTHING;
  RETURN NULL;
END $$;
CREATE OR REPLACE TRIGGER trigger_user_agent_strings_queue_cleanup_candidate
  AFTER INSERT ON user_agent_strings FOR EACH ROW
  EXECUTE FUNCTION fn_register_new_user_agent_string_cleanup_candidate();

-- Each ballot family records the newest aged superseding event it has inspected.
DO $$ BEGIN
  CREATE TYPE vote_ballot_cleanup_families AS ENUM (
    'post_votes', 'topic_votes', 'hostname_votes', 'rss_feed_item_votes',
    'agent_moderation_votes', 'user_vouch_votes',
    'relation__user__category__topic__votes',
    'relation__post__category__topic__votes',
    'relation__post__category__topic_alias__votes',
    'relation__post__related__post__votes',
    'relation__post__related__url__votes',
    'relation__topic__related__topic__votes',
    'relation__topic__category__topic__votes',
    'relation__topic__publisher_type__topic__votes',
    'relation__topic__faq__post__votes',
    'relation__topic__related__post__votes',
    'relation__topic__related__url__votes',
    'relation__topic__faq__url__votes',
    'relation__topic__guide__url__votes',
    'relation__topic__landing_page__url__votes',
    'relation__topic__terms_of_service__url__votes',
    'relation__rss_feed_item__category__topic__votes',
    'relation__rss_feed_item__category__topic_alias__votes'
  );
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
COMMENT ON TYPE vote_ballot_cleanup_families IS 'Fixed ballot families eligible for one independent retention cursor each.';

CREATE TABLE IF NOT EXISTS deleted_user_ballot_cleanup_cursors (
  is_singleton BOOLEAN PRIMARY KEY DEFAULT true CHECK (is_singleton),
  family vote_ballot_cleanup_families NOT NULL,
  cursor_owner_id UUID,
  cursor_entity_id UUID,
  cursor_ballot_id UUID,
  sweep_upper_bound_id UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CHECK ((cursor_entity_id IS NULL) = (cursor_ballot_id IS NULL)),
  CHECK (cursor_entity_id IS NULL OR cursor_owner_id IS NOT NULL)
);
CREATE OR REPLACE TRIGGER trigger_deleted_user_ballot_cleanup_cursors_updated_at
  BEFORE UPDATE ON deleted_user_ballot_cleanup_cursors
  FOR EACH ROW EXECUTE FUNCTION fn_update_updated_at();
COMMENT ON TABLE deleted_user_ballot_cleanup_cursors IS 'Position of the cyclic ballot pass after the user deletion drain.';
COMMENT ON COLUMN deleted_user_ballot_cleanup_cursors.is_singleton IS 'The one post-deletion ballot cleanup sweep.';
COMMENT ON COLUMN deleted_user_ballot_cleanup_cursors.family IS 'Concrete ballot family at the current position.';
COMMENT ON COLUMN deleted_user_ballot_cleanup_cursors.cursor_owner_id IS 'Last inspected user UUID or current owner when the ballot position is set.';
COMMENT ON COLUMN deleted_user_ballot_cleanup_cursors.cursor_entity_id IS 'Entity key of the last inspected ballot within the current owner.';
COMMENT ON COLUMN deleted_user_ballot_cleanup_cursors.cursor_ballot_id IS 'Ballot UUID of the last inspected ballot within the current owner and entity.';
COMMENT ON COLUMN deleted_user_ballot_cleanup_cursors.sweep_upper_bound_id IS 'Frozen inclusive user UUID boundary for the active cycle.';
COMMENT ON COLUMN deleted_user_ballot_cleanup_cursors.updated_at IS 'Last committed position change.';

CREATE TABLE IF NOT EXISTS vote_ballot_cleanup_cursors (
  family vote_ballot_cleanup_families PRIMARY KEY,
  cursor_vote_id UUID,
  sweep_cutoff_id UUID,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE OR REPLACE TRIGGER trigger_vote_ballot_cleanup_cursors_updated_at
  BEFORE UPDATE ON vote_ballot_cleanup_cursors FOR EACH ROW EXECUTE FUNCTION fn_update_updated_at();
COMMENT ON TABLE vote_ballot_cleanup_cursors IS 'One monotonic aged-superseder frontier and frozen sweep end per ballot table.';
COMMENT ON COLUMN vote_ballot_cleanup_cursors.family IS 'Concrete ballot family selected by the cleanup worker.';
COMMENT ON COLUMN vote_ballot_cleanup_cursors.cursor_vote_id IS 'Last fully processed superseding ballot ID; not a durable relationship to a ballot.';
COMMENT ON COLUMN vote_ballot_cleanup_cursors.sweep_cutoff_id IS 'Frozen exclusive UUIDv7 upper bound for the current sweep.';
COMMENT ON COLUMN vote_ballot_cleanup_cursors.updated_at IS 'Last committed ballot sweep progress.';

CREATE TABLE IF NOT EXISTS post_vote_retained_daily_counts (
  id UUID DEFAULT uuidv7() PRIMARY KEY,
  day DATE NOT NULL UNIQUE,
  count BIGINT NOT NULL CHECK (count >= 0),
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL
);
COMMENT ON TABLE post_vote_retained_daily_counts IS 'Anonymous daily count of post vote events removed by ballot retention, preserving historical engagement metrics.';
COMMENT ON COLUMN post_vote_retained_daily_counts.id IS 'Identity of this anonymous daily aggregate row.';
COMMENT ON COLUMN post_vote_retained_daily_counts.day IS 'UTC day of the removed ballot event.';
COMMENT ON COLUMN post_vote_retained_daily_counts.count IS 'Number of qualifying removed post vote events on this day.';
COMMENT ON COLUMN post_vote_retained_daily_counts.created_at IS 'When this aggregate row was created, derived from its UUIDv7 ID.';
