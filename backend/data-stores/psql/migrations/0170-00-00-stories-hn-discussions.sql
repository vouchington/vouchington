-- Coalesced pre-launch domain baseline.
-- Merged from: 0250-00-00-stories.sql, 0260-00-00-story-posts.sql, 0290-00-00-hn-discussions.sql

-- ==========================================================================
-- 0250-00-00-stories.sql
-- ============================================================================

-- ============================================================================
-- Stories
-- ============================================================================

CREATE TABLE IF NOT EXISTS stories (
  id UUID DEFAULT uuidv7() PRIMARY KEY,
  title TEXT,
  published_at TIMESTAMPTZ,
  cluster_reason TEXT,

  official_rss_feed_item_id UUID REFERENCES rss_feed_items(id) ON DELETE SET NULL,
  official_locked_at TIMESTAMPTZ,

  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  deleted_at TIMESTAMPTZ,

  CHECK (title IS NULL OR char_length(title) BETWEEN 1 AND 500)
);

CREATE OR REPLACE TRIGGER trigger_stories_updated_at
BEFORE UPDATE ON stories
FOR EACH ROW
EXECUTE FUNCTION fn_update_updated_at();

CREATE INDEX IF NOT EXISTS idx_stories__id_desc
ON stories (id DESC)
WHERE deleted_at IS NULL;

-- Index for looking up stories by their official item
CREATE INDEX IF NOT EXISTS idx_stories__official_rss_feed_item_id
ON stories (official_rss_feed_item_id)
WHERE official_rss_feed_item_id IS NOT NULL;

COMMENT ON TABLE stories IS 'Groups of related RSS feed items covering the same news event.';
COMMENT ON COLUMN stories.title IS 'LLM-generated summary title for the story cluster.';
COMMENT ON COLUMN stories.published_at IS 'When the event actually occurred (agent-determined, not row creation time).';
COMMENT ON COLUMN stories.cluster_reason IS 'LLM-generated explanation of why the articles in this story were grouped together.';
COMMENT ON COLUMN stories.official_rss_feed_item_id IS 'The canonical/official item for this story (e.g. original press release).';
COMMENT ON COLUMN stories.official_locked_at IS 'When set by admin, prevents agents from overriding the official item selection.';

-- ==========================================================================
-- 0260-00-00-story-posts.sql
-- ============================================================================

-- Junction table linking story posts to stories
-- One post per story, with the user who initiated the story post creation
CREATE TABLE IF NOT EXISTS story_posts (
  -- Foreign key added after classifier_prompt_versions is created in 0635.
  -- guardrails-disable-next-line uuid-must-be-key
  prompt_version_id UUID,
  resolved_model TEXT,
  CONSTRAINT chk_story_posts__prompt_model CHECK (
    (prompt_version_id IS NULL AND resolved_model IS NULL)
    OR (prompt_version_id IS NOT NULL AND resolved_model IS NOT NULL AND btrim(resolved_model) <> '')
  ),
  post_id UUID NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  story_id UUID NOT NULL REFERENCES stories(id) ON DELETE CASCADE,
  initiated_by_id UUID NOT NULL REFERENCES users(id) ON DELETE CASCADE,

  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,

  PRIMARY KEY (post_id)
);

CREATE OR REPLACE TRIGGER trigger_story_posts_updated_at
BEFORE UPDATE ON story_posts
FOR EACH ROW
EXECUTE FUNCTION fn_update_updated_at();

-- One post per story
CREATE UNIQUE INDEX IF NOT EXISTS idx_story_posts__story_id
ON story_posts (story_id);

CREATE INDEX IF NOT EXISTS idx_story_posts__prompt_version_id
  ON story_posts (prompt_version_id) WHERE prompt_version_id IS NOT NULL;
COMMENT ON COLUMN story_posts.prompt_version_id IS 'Prompt revision used for this summary, when generated from a versioned prompt.';
COMMENT ON COLUMN story_posts.resolved_model IS 'Concrete priced model requested for this prompt revision at dispatch.';
COMMENT ON TABLE story_posts IS 'Junction table linking story posts to stories. One post per story.';
COMMENT ON COLUMN story_posts.post_id IS 'FK to the story post.';
COMMENT ON COLUMN story_posts.story_id IS 'FK to the story being discussed.';
COMMENT ON COLUMN story_posts.initiated_by_id IS 'The user who requested the story post creation.';


-- FK for rss_feed_items.story_id (column defined in 0080 without FK due to circular dependency with stories table)

DO $$ BEGIN
  IF NOT EXISTS (
    SELECT 1
    FROM pg_constraint
    WHERE conname = 'fk_rss_feed_items_story_id'
      AND conrelid = 'rss_feed_items'::regclass
  ) THEN
    ALTER TABLE rss_feed_items ADD CONSTRAINT fk_rss_feed_items_story_id FOREIGN KEY (story_id) REFERENCES stories(id) ON DELETE SET NULL NOT VALID;
  END IF;
END $$;


ALTER TABLE rss_feed_items VALIDATE CONSTRAINT fk_rss_feed_items_story_id;

-- Current indexes for fresh schema bootstrap.
CREATE INDEX IF NOT EXISTS idx_story_posts__initiated_by_id
  ON story_posts (initiated_by_id, post_id)
  WHERE initiated_by_id IS NOT NULL;
