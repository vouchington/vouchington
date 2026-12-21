-- User playback position for podcast episodes.
-- Keyed by (user_id, rss_feed_item_id); one row per user per episode.
-- Only a different player or a higher sequence updates the saved position.
-- completed_at is cleared when playback resumes.

CREATE TABLE IF NOT EXISTS podcast_playback_positions (
  user_id             UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rss_feed_item_id    UUID NOT NULL REFERENCES rss_feed_items(id) ON DELETE CASCADE,
  position_seconds    FLOAT NOT NULL DEFAULT 0,
  playback_session_id UUID NOT NULL,
  report_sequence     BIGINT NOT NULL,
  completed_at        TIMESTAMPTZ NULL,
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (user_id, rss_feed_item_id)
);

CREATE INDEX IF NOT EXISTS idx_podcast_playback_positions__rss_feed_item_id
ON podcast_playback_positions (rss_feed_item_id);

CREATE OR REPLACE TRIGGER trigger_podcast_playback_positions_updated_at
BEFORE UPDATE ON podcast_playback_positions
FOR EACH ROW
EXECUTE FUNCTION fn_update_updated_at();

COMMENT ON TABLE podcast_playback_positions IS 'Tracks per-user playback progress for podcast episodes. One row per (user, rss_feed_item) pair.';
COMMENT ON COLUMN podcast_playback_positions.user_id IS 'The user whose playback position is being tracked.';
COMMENT ON COLUMN podcast_playback_positions.rss_feed_item_id IS 'The podcast episode (rss_feed_items row) being tracked.';
COMMENT ON COLUMN podcast_playback_positions.position_seconds IS 'Playback offset in seconds from the last applied report.';
COMMENT ON COLUMN podcast_playback_positions.playback_session_id IS 'Random UUID of the mounted player that last saved. A different player starts its own sequence.';
COMMENT ON COLUMN podcast_playback_positions.report_sequence IS 'Last applied sequence for this player. Older or equal reports from the same player cannot overwrite progress or completion.';
COMMENT ON COLUMN podcast_playback_positions.completed_at IS 'Time the last applied report recorded completion. NULL when that report indicated playback in progress.';
COMMENT ON COLUMN podcast_playback_positions.updated_at IS 'Updated by the trigger when a report changes the row.';
