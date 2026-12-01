-- Coalesced pre-launch domain baseline.
-- Merged from: 0015-00-00-rss-feeds.sql, 0360-00-00-rss-feed-source-management.sql, 0370-00-00-rss-feed-open-source-creation.sql, 0380-00-00-sanitize-rss-feed-item-dates.sql, 0420-00-00-explain-analyze-query-indexes.sql

-- ==========================================================================
-- 0015-00-00-rss-feeds.sql
-- ============================================================================

DO $$ BEGIN
  CREATE TYPE rss_feed_content_types AS ENUM ('article', 'podcast', 'video', 'mixed');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS rss_feeds (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  created_via content_creation_channels NOT NULL,
  created_via_oauth_client_id UUID,
  CONSTRAINT rss_feeds_created_via_oauth_client_id_check CHECK (created_via_oauth_client_id IS NULL OR (created_via IS NOT NULL AND created_via IN ('api', 'mcp'))),

  -- Check after the feed-rank trigger writes the URL, avoiding an FK lock upgrade.
  rss_feed_url_id UUID NOT NULL REFERENCES urls ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  topic_id UUID NOT NULL REFERENCES topics ON DELETE RESTRICT, -- the owner of this feed
  title TEXT,
  CHECK (char_length(title) <= 255),
  CHECK (title = TRIM(title)),

  -- for pulling the feed
  last_modified_at TIMESTAMPTZ,
  etag TEXT,

  -- canonical redirect chain: set when this feed is a 301/308 redirect to another feed
  canonical_rss_feed_id UUID REFERENCES rss_feeds ON DELETE SET NULL,
  CHECK (canonical_rss_feed_id IS NULL OR canonical_rss_feed_id != id),

  search_vector TSVECTOR GENERATED ALWAYS AS (
    setweight(to_tsvector('voucha_english', COALESCE(title, '')), 'A')
  ) STORED,

  created_by_id UUID REFERENCES users ON DELETE SET NULL,
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  deleted_at TIMESTAMPTZ,
  hard_delete_requested_at TIMESTAMPTZ,
  CONSTRAINT rss_feeds_hard_delete_requires_hidden
    CHECK (hard_delete_requested_at IS NULL OR deleted_at IS NOT NULL),
  updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,

  feed_type rss_feed_content_types NOT NULL DEFAULT 'article',
  is_enabled BOOLEAN NOT NULL DEFAULT FALSE,
  is_discoverable BOOLEAN NOT NULL DEFAULT FALSE,
  declared_language TEXT CHECK (declared_language IS NULL OR (declared_language = LOWER(declared_language) AND LENGTH(declared_language) <= 10)),
  should_ignore_robots_txt BOOLEAN, -- whether robots.txt allow/disallow rules are ignored for this specific feed. NULL = inherit from hostname or global config
  unreliable_status_codes SMALLINT[] -- RSS fetch HTTP status codes that should retry instead of soft-deleting this feed. NULL = inherit from hostname; empty array = no override statuses
);

CREATE INDEX IF NOT EXISTS idx_rss_feeds__created_by_id
  ON rss_feeds (created_by_id) WHERE created_by_id IS NOT NULL;
COMMENT ON COLUMN rss_feeds.hard_delete_requested_at IS 'Accepted asynchronous hard deletion marker; workers drain bounded child pages and recover unfinished feeds.';

CREATE OR REPLACE TRIGGER trigger_rss_feeds_updated_at
BEFORE UPDATE ON rss_feeds
FOR EACH ROW
EXECUTE FUNCTION fn_update_updated_at();

-- feeds must be unique by rss feed url
CREATE UNIQUE INDEX IF NOT EXISTS idx_rss_feeds__rss_feed_url_id
ON rss_feeds (rss_feed_url_id)
WHERE deleted_at IS NULL;

-- Recovery scans only feeds whose asynchronous hard delete is still in progress.
CREATE INDEX IF NOT EXISTS idx_rss_feeds__hard_delete_pending_id
ON rss_feeds (id)
WHERE hard_delete_requested_at IS NOT NULL;

-- RI-usable index for the rss_feed_url_id FK (the unique index above is partial, so it isn't RI-usable)
CREATE INDEX IF NOT EXISTS idx_rss_feeds__rss_feed_url_id_bare
ON rss_feeds (rss_feed_url_id);

-- for finding feeds by topic
CREATE INDEX IF NOT EXISTS idx_rss_feeds__topic_id
ON rss_feeds (topic_id);

CREATE UNIQUE INDEX IF NOT EXISTS idx_rss_feeds__topic_id__unique
ON rss_feeds (topic_id)
WHERE deleted_at IS NULL;

-- for searching feeds by text
CREATE INDEX IF NOT EXISTS idx_rss_feeds__search_vector
ON rss_feeds USING GIN (search_vector)
WHERE deleted_at IS NULL;

-- backs the LOWER(title) LIKE LOWER('%…%') substring fallback in searchRssFeeds; LOWER() defeats
-- a plain-column trigram index, so the expression itself must be indexed
CREATE INDEX IF NOT EXISTS idx_rss_feeds__title_trgm
ON rss_feeds USING GIN (LOWER(title) gin_trgm_ops)
WHERE deleted_at IS NULL;

-- for filtering feeds by type and covering id-scoped feed_type lookups
CREATE INDEX IF NOT EXISTS idx_rss_feeds__feed_type
ON rss_feeds (feed_type, id)
WHERE deleted_at IS NULL;

-- for walking canonical redirect chains
CREATE INDEX IF NOT EXISTS idx_rss_feeds__canonical_rss_feed_id
ON rss_feeds (canonical_rss_feed_id, id)
WHERE canonical_rss_feed_id IS NOT NULL;

-- for fast feed-enabled checks without joining enablement_changes
CREATE INDEX IF NOT EXISTS idx_rss_feeds__is_enabled
ON rss_feeds (id)
WHERE is_enabled = TRUE AND deleted_at IS NULL;

-- Keep the rare disabled-feed search page on an ordered partial index as feed volume grows.
CREATE INDEX IF NOT EXISTS idx_rss_feeds__disabled
ON rss_feeds (id DESC)
WHERE is_enabled = FALSE AND deleted_at IS NULL;

-- for public feed queries that require both current-state gates
CREATE INDEX IF NOT EXISTS idx_rss_feeds__enabled__discoverable
ON rss_feeds (id)
WHERE is_enabled = TRUE AND is_discoverable = TRUE AND deleted_at IS NULL;

COMMENT ON TABLE rss_feeds IS 'RSS/Atom feeds associated with topics. Each topic has at most one active feed.';
COMMENT ON COLUMN rss_feeds.rss_feed_url_id IS 'The URL of the RSS/Atom feed.';
COMMENT ON COLUMN rss_feeds.topic_id IS 'The topic that owns this feed.';
COMMENT ON COLUMN rss_feeds.title IS 'Display title of the feed.';
COMMENT ON COLUMN rss_feeds.last_modified_at IS 'HTTP Last-Modified header from the last successful fetch.';
COMMENT ON COLUMN rss_feeds.etag IS 'HTTP ETag header from the last successful fetch.';
COMMENT ON COLUMN rss_feeds.feed_type IS 'Content type of the feed: article, podcast, video, or mixed.';
COMMENT ON COLUMN rss_feeds.is_enabled IS 'Whether this feed is enabled for fetching. Denormalized from rss_feed_setting_changes for query performance; kept in sync by trigger_project_rss_feed_enablement.';
COMMENT ON COLUMN rss_feeds.is_discoverable IS 'Whether this feed is publicly discoverable. Denormalized from rss_feed_setting_changes for query performance; kept in sync by trigger_project_rss_feed_discoverability.';
COMMENT ON COLUMN rss_feeds.canonical_rss_feed_id IS 'The canonical feed this feed permanently redirects to (HTTP 301/308). NULL if this is the canonical feed.';
COMMENT ON COLUMN rss_feeds.should_ignore_robots_txt IS 'Whether robots.txt allow/disallow rules are ignored for fetching this RSS feed. NULL = inherit from hostname then global DynamicConfig. TRUE = always ignore. FALSE = always enforce.';
COMMENT ON COLUMN rss_feeds.unreliable_status_codes IS 'RSS feed fetch HTTP status codes that should retry instead of soft-deleting this feed. NULL = inherit from hostname. Empty array = no unreliable statuses, overriding hostname defaults.';
COMMENT ON COLUMN rss_feeds.declared_language IS 'Feed-declared language from <language> or xml:lang element';

-- Current fetch timing is isolated from rss_feeds so fetch timestamp writes never churn
-- rss_feeds's GIN search/trigram indexes, B-tree indexes, or update triggers.
-- Row presence means the feed is live and enabled; re-enabling starts with NULL timestamps.
CREATE TABLE IF NOT EXISTS rss_feed_fetch_states (
  rss_feed_id UUID PRIMARY KEY REFERENCES rss_feeds (id) ON DELETE CASCADE,
  crawl_tier SMALLINT NOT NULL DEFAULT 5 CHECK (crawl_tier BETWEEN 1 AND 5),
  last_fetch_succeeded_at TIMESTAMPTZ,
  last_fetch_failed_at TIMESTAMPTZ
) WITH (fillfactor = 90);
COMMENT ON TABLE rss_feed_fetch_states IS 'Current fetch timing and crawl tier for live enabled RSS feeds. Row presence means the feed is eligible for dispatch; disabling or soft-deleting removes the row.';
COMMENT ON COLUMN rss_feed_fetch_states.rss_feed_id IS 'Live enabled RSS feed owning this state; also the stable tie breaker for dispatch cursors.';
COMMENT ON COLUMN rss_feed_fetch_states.crawl_tier IS 'Projected crawl tier (1-5) from mv_rss_feed_crawl_tiers; defaults to 5 for new feeds and syncs on materialized view refresh.';
COMMENT ON COLUMN rss_feed_fetch_states.last_fetch_succeeded_at IS 'When the feed last returned content (including HTTP 304); exposed as last_fetched_at in view_rss_feeds.';
COMMENT ON COLUMN rss_feed_fetch_states.last_fetch_failed_at IS 'When the feed last failed on its final fetch attempt or was skipped by crawl policy (not crawlable, Web Risk 400, robots disallow).';

-- Seek live enabled healthy feeds oldest-fetched first within each crawl tier for due and backfill walks.
-- INCLUDE enables Index Only Scans on the narrow state table in both custom and generic plans.
CREATE INDEX IF NOT EXISTS idx_rss_feed_fetch_states__healthy_fetch_due
ON rss_feed_fetch_states (
  crawl_tier ASC,
  COALESCE(last_fetch_succeeded_at, '-infinity'::timestamptz) ASC,
  rss_feed_id ASC
)
INCLUDE (last_fetch_succeeded_at, last_fetch_failed_at)
WHERE last_fetch_failed_at IS NULL OR last_fetch_failed_at < last_fetch_succeeded_at;

-- Seek live enabled failing feeds oldest-failed first across all tiers for retry walks.
-- INCLUDE enables Index Only Scans on the narrow state table so custom plans never fall back to Bitmap + Sort.
CREATE INDEX IF NOT EXISTS idx_rss_feed_fetch_states__failing_fetch_due
ON rss_feed_fetch_states (last_fetch_failed_at ASC, rss_feed_id ASC)
INCLUDE (last_fetch_succeeded_at, crawl_tier)
WHERE last_fetch_failed_at IS NOT NULL
  AND (last_fetch_succeeded_at IS NULL OR last_fetch_failed_at >= last_fetch_succeeded_at);

CREATE OR REPLACE FUNCTION fn_project_rss_feed_fetch_state()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.is_enabled = TRUE AND NEW.deleted_at IS NULL THEN
    INSERT INTO rss_feed_fetch_states (rss_feed_id)
    VALUES (NEW.id)
    ON CONFLICT (rss_feed_id) DO NOTHING;
  ELSIF TG_OP = 'UPDATE' THEN
    DELETE FROM rss_feed_fetch_states
    WHERE rss_feed_id = NEW.id;
  END IF;
  RETURN NULL;
END;
$$;
COMMENT ON FUNCTION fn_project_rss_feed_fetch_state() IS 'Keeps rss_feed_fetch_states row presence synchronized with live enabled RSS feeds; disabling or soft-deleting removes the row and re-enabling starts with NULL timestamps.';
CREATE TRIGGER trigger_project_rss_feed_fetch_state
AFTER INSERT OR UPDATE OF is_enabled, deleted_at ON rss_feeds
FOR EACH ROW EXECUTE FUNCTION fn_project_rss_feed_fetch_state();

-- The feed projection on urls is updated for direct feed writes as well as
-- enablement changes projected from rss_feed_setting_changes.
CREATE OR REPLACE FUNCTION fn_update_url_feed_rank()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  affected_url_id UUID;
  next_rank SMALLINT;
BEGIN
  FOR affected_url_id IN
    SELECT DISTINCT candidate_url_id
    FROM unnest(ARRAY[
      CASE WHEN TG_OP <> 'INSERT' THEN OLD.rss_feed_url_id ELSE NULL END,
      CASE WHEN TG_OP <> 'DELETE' THEN NEW.rss_feed_url_id ELSE NULL END
    ]) AS candidate_url_id
    WHERE candidate_url_id IS NOT NULL
    ORDER BY candidate_url_id
  LOOP
    -- This lock is compatible with the FK's KEY SHARE lock. A separate
    -- statement after acquiring it sees feed changes committed while waiting.
    PERFORM 1 FROM urls WHERE id = affected_url_id FOR NO KEY UPDATE;
    IF NOT FOUND THEN CONTINUE; END IF; -- URL deletion cascade.

    SELECT CASE WHEN EXISTS (
      SELECT 1 FROM rss_feeds
      WHERE rss_feed_url_id = affected_url_id
        AND deleted_at IS NULL AND is_enabled
    ) THEN 0 ELSE 1 END INTO next_rank;

    UPDATE urls SET feed_rank = next_rank
    WHERE id = affected_url_id;
  END LOOP;
  RETURN NULL;
END;
$$;
COMMENT ON FUNCTION fn_update_url_feed_rank() IS 'Keeps each affected URL rank synchronized with live enabled RSS feeds, including feed moves and setting projections.';
CREATE TRIGGER trigger_sync_url_feed_rank
AFTER INSERT OR UPDATE OF rss_feed_url_id, is_enabled, deleted_at OR DELETE ON rss_feeds
FOR EACH ROW EXECUTE FUNCTION fn_update_url_feed_rank();

CREATE TYPE rss_feed_setting_change_types AS ENUM ('enablement', 'discoverability');
-- A hard-delete marker fences new references while bounded child pages drain. The row
-- lock serializes with the transaction setting hard_delete_requested_at.
CREATE OR REPLACE FUNCTION fn_reject_rss_feed_child_reference()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  target_id UUID := (to_jsonb(NEW) ->> TG_ARGV[0])::uuid;
BEGIN
  IF target_id IS NULL THEN RETURN NEW; END IF;
  PERFORM 1 FROM rss_feeds
  WHERE id = target_id AND hard_delete_requested_at IS NULL
  FOR SHARE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'RSS feed is pending hard deletion'
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER trigger_curated_aside_items_guard_rss_feed_hard_delete
BEFORE INSERT OR UPDATE OF rss_feed_id ON curated_aside_items
FOR EACH ROW EXECUTE FUNCTION fn_reject_rss_feed_child_reference('rss_feed_id');

CREATE TABLE IF NOT EXISTS rss_feed_setting_changes (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  rss_feed_id UUID NOT NULL REFERENCES rss_feeds(id) ON DELETE CASCADE,
  change_type rss_feed_setting_change_types NOT NULL,
  is_enabled BOOLEAN NOT NULL,
  changed_by_id UUID REFERENCES retained_user_identities(id) ON DELETE RESTRICT,
  reason TEXT CHECK (reason IS NULL OR char_length(reason) <= 1000),
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL
);
CREATE INDEX idx_rss_feed_setting_changes__feed_type_id ON rss_feed_setting_changes(rss_feed_id, change_type, id DESC);
CREATE INDEX idx_rss_feed_setting_changes__changed_by_id ON rss_feed_setting_changes(changed_by_id) WHERE changed_by_id IS NOT NULL;
COMMENT ON TYPE rss_feed_setting_change_types IS 'Independent fetch enablement and public discoverability decisions.';
CREATE TRIGGER trigger_rss_feed_setting_changes_guard_hard_delete
BEFORE INSERT OR UPDATE OF rss_feed_id ON rss_feed_setting_changes
FOR EACH ROW EXECUTE FUNCTION fn_reject_rss_feed_child_reference('rss_feed_id');

COMMENT ON TABLE rss_feed_setting_changes IS 'Append-only feed setting decisions; current values are the latest row per feed and change type.
Retention window: A change is deleted once a newer change for the same feed and change type is 90 days old. The latest change per feed and change type never expires.
Retention owner: runDataRetentionCleanup, history cleanup (cleanupHistories), rss_feed_setting_changes pass';
COMMENT ON COLUMN rss_feed_setting_changes.rss_feed_id IS 'RSS feed whose setting changed.';
COMMENT ON COLUMN rss_feed_setting_changes.change_type IS 'Setting whose value this decision changes.';
COMMENT ON COLUMN rss_feed_setting_changes.is_enabled IS 'Value after this setting decision.';
COMMENT ON COLUMN rss_feed_setting_changes.changed_by_id IS 'Retained identity of the decision actor; never current authorization.';
COMMENT ON COLUMN rss_feed_setting_changes.reason IS 'Optional bounded reason for the decision.';
CREATE TRIGGER trigger_ensure_rss_feed_setting_changes_actor BEFORE INSERT ON rss_feed_setting_changes FOR EACH ROW EXECUTE FUNCTION fn_ensure_retained_actor_identity('changed_by_id');
CREATE TRIGGER trigger_rss_feed_setting_changes_append_only BEFORE UPDATE OR DELETE ON rss_feed_setting_changes FOR EACH ROW EXECUTE FUNCTION fn_reject_mutation();
CREATE TRIGGER trigger_project_rss_feed_enablement AFTER INSERT ON rss_feed_setting_changes
FOR EACH ROW WHEN (NEW.change_type = 'enablement')
EXECUTE FUNCTION fn_project_latest_change('rss_feeds', 'id', 'rss_feed_id', 'is_enabled', 'is_enabled', 'change_type', 'enablement');
CREATE TRIGGER trigger_project_rss_feed_discoverability AFTER INSERT ON rss_feed_setting_changes
FOR EACH ROW WHEN (NEW.change_type = 'discoverability')
EXECUTE FUNCTION fn_project_latest_change('rss_feeds', 'id', 'rss_feed_id', 'is_discoverable', 'is_enabled', 'change_type', 'discoverability');

-------------------------------------------------------------------------------
-- rss_feed_items
-------------------------------------------------------------------------------

DO $$ BEGIN
  CREATE TYPE rss_feed_item_media_types AS ENUM ('article', 'audio', 'video');
EXCEPTION
  WHEN duplicate_object THEN NULL;
END $$;

CREATE TABLE IF NOT EXISTS rss_feed_item_guids (
  id UUID PRIMARY KEY DEFAULT uuidv7(),

  -- GUID as defined by the RSS feed; unique per feed hostname.
  -- This remains unpartitioned so it can enforce global ingest deduplication.
  guid TEXT NOT NULL,
  CHECK (guid = TRIM(guid)),

  -- The hostname of the RSS feed URL; used with guid for deduplication.
  -- GUIDs are only unique per feed domain, not per item URL (item URLs can change).
  url_hostname_id UUID NOT NULL REFERENCES url_hostnames (id) ON DELETE CASCADE,
  UNIQUE (url_hostname_id, guid) INCLUDE (id)
);

CREATE TABLE IF NOT EXISTS rss_feed_items (
  -- Shared with rss_feed_item_guids; the identity row is inserted first.
  id UUID PRIMARY KEY REFERENCES rss_feed_item_guids (id) ON DELETE CASCADE,
  votes_score_up DOUBLE PRECISION NOT NULL DEFAULT 0 CONSTRAINT chk_rss_feed_items_votes_score_up CHECK (votes_score_up >= 0),
  votes_score_none DOUBLE PRECISION NOT NULL DEFAULT 0 CONSTRAINT chk_rss_feed_items_votes_score_none CHECK (votes_score_none >= 0),
  votes_score_down DOUBLE PRECISION NOT NULL DEFAULT 0 CONSTRAINT chk_rss_feed_items_votes_score_down CHECK (votes_score_down >= 0),
  votes_count_up INT NOT NULL DEFAULT 0 CONSTRAINT chk_rss_feed_items_votes_count_up CHECK (votes_count_up >= 0),
  votes_count_none INT NOT NULL DEFAULT 0 CONSTRAINT chk_rss_feed_items_votes_count_none CHECK (votes_count_none >= 0),
  votes_count_down INT NOT NULL DEFAULT 0 CONSTRAINT chk_rss_feed_items_votes_count_down CHECK (votes_count_down >= 0),
  votes_score_sort DOUBLE PRECISION GENERATED ALWAYS AS (fn_wilson_score_lower_bound(votes_score_up, votes_score_up + votes_score_none + votes_score_down)) STORED,
  votes_score_net DOUBLE PRECISION GENERATED ALWAYS AS (votes_score_up - votes_score_down) STORED,

  has_hacker_news_references BOOLEAN NOT NULL DEFAULT FALSE,
  -- Check after the publication-maximum trigger writes the URL, avoiding an FK lock upgrade.
  url_id UUID NOT NULL REFERENCES urls ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  data JSONB NOT NULL, -- dump of the data

  -- bedrock nova multimodal v1 embedding
  bedrock_nova_multimodal_v1_content_sha256 BYTEA NOT NULL,
  CHECK (OCTET_LENGTH(bedrock_nova_multimodal_v1_content_sha256) = 32),
  bedrock_nova_multimodal_v1_input_sha256 BYTEA,
  CHECK (bedrock_nova_multimodal_v1_input_sha256 IS NULL OR OCTET_LENGTH(bedrock_nova_multimodal_v1_input_sha256) = 32),
  bedrock_nova_multimodal_v1_embedding VECTOR(1024),
  bedrock_nova_multimodal_v1_embedding_created_at TIMESTAMPTZ,
  bedrock_nova_multimodal_v1_input_token_count INT,
  CONSTRAINT chk_rss_feed_item__bedrock_nova_multimodal_v1_input_token_count CHECK (bedrock_nova_multimodal_v1_input_token_count IS NULL OR bedrock_nova_multimodal_v1_input_token_count >= 0),

  gemini_embedding_2_content_sha256 BYTEA NOT NULL,
  CHECK (OCTET_LENGTH(gemini_embedding_2_content_sha256) = 32),
  gemini_embedding_2_input_sha256 BYTEA,
  CHECK (gemini_embedding_2_input_sha256 IS NULL OR OCTET_LENGTH(gemini_embedding_2_input_sha256) = 32),
  gemini_embedding_2_embedding halfvec(1536),
  gemini_embedding_2_embedding_created_at TIMESTAMPTZ,
  gemini_embedding_2_input_token_count INT,
  CONSTRAINT chk_rss_feed_item__gemini_embedding_2_input_token_count CHECK (gemini_embedding_2_input_token_count IS NULL OR gemini_embedding_2_input_token_count >= 0),

  -- full text search vector; trigger-maintained by fn_update_rss_feed_items_search_vector so
  -- unrelated updates (embeddings, language detection) skip the tsvector rebuild
  search_vector TSVECTOR,

  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  deleted_at TIMESTAMPTZ,
  updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,

  media_type rss_feed_item_media_types NOT NULL DEFAULT 'article',
  enclosure_url TEXT,
  CHECK (enclosure_url IS NULL OR char_length(enclosure_url) <= 2048),
  enclosure_media_type_id BIGINT REFERENCES media_types(id) ON DELETE RESTRICT,
  enclosure_length BIGINT,
  CHECK (enclosure_length IS NULL OR enclosure_length >= 0),
  duration_seconds INT,
  CHECK (duration_seconds IS NULL OR duration_seconds >= 0),
  thumbnail_url TEXT,
  CHECK (thumbnail_url IS NULL OR char_length(thumbnail_url) <= 2048),
  video_id TEXT,
  CHECK (video_id IS NULL OR char_length(video_id) <= 255),
  video_platform TEXT,
  CHECK (video_platform IS NULL OR char_length(video_platform) <= 64),

  -- language detection
  lingua_rs_detected_language TEXT CHECK (lingua_rs_detected_language IS NULL OR (lingua_rs_detected_language = LOWER(lingua_rs_detected_language) AND LENGTH(lingua_rs_detected_language) <= 10)),
  lingua_rs_content_sha256 BYTEA CHECK (lingua_rs_content_sha256 IS NULL OR LENGTH(lingua_rs_content_sha256) = 32),
  lingua_rs_input_sha256 BYTEA CHECK (lingua_rs_input_sha256 IS NULL OR LENGTH(lingua_rs_input_sha256) = 32),
  lingua_rs_results JSONB,
  lingua_rs_detected_at TIMESTAMPTZ,

  -- story clustering (FK added later when stories table exists)
  story_id UUID,
  story_locked_at TIMESTAMPTZ,

  votes_snapshot_xmax XID8,
  votes_snapshot_xip_count INTEGER,
  CONSTRAINT chk_rss_feed_items_votes_snapshot_complete CHECK (
    (votes_snapshot_xmax IS NULL AND votes_snapshot_xip_count IS NULL)
    OR (votes_snapshot_xmax IS NOT NULL AND votes_snapshot_xip_count IS NOT NULL AND votes_snapshot_xip_count >= 0)
  ),

  -- for sorting: prevents publishers from continuously bumping items
  -- earliest of isoDate, pubDate, and fetch time (missing feed dates treated as infinity)
  published_at TIMESTAMPTZ GENERATED ALWAYS AS (
    LEAST(
      COALESCE(fn_text_to_timestamptz(data->>'isoDate'), 'infinity'::timestamptz),
      COALESCE(fn_text_to_timestamptz(data->>'pubDate'), 'infinity'::timestamptz),
      uuid_extract_timestamp(id)
    )
  ) STORED,
  CONSTRAINT fk_rss_feed_items__retained_identity FOREIGN KEY (id)
    REFERENCES retained_rss_feed_item_identities (id) ON DELETE RESTRICT
) PARTITION BY RANGE (id);

-- The content INSERT calls this once before consuming its input. The immediate FK can then
-- check each live row against a retained root established by this transaction.
CREATE OR REPLACE FUNCTION fn_register_retained_rss_feed_item_batch(ids UUID[])
RETURNS BOOLEAN LANGUAGE plpgsql AS $$
DECLARE pending_ids UUID[] := ids;
BEGIN
  WHILE cardinality(pending_ids) > 0 LOOP
    WITH created AS (
      INSERT INTO retained_rss_feed_item_identities (id)
      SELECT id FROM unnest(pending_ids) AS input(id)
      ORDER BY id
      ON CONFLICT (id) DO NOTHING
      RETURNING id
    )
    SELECT ARRAY(
      SELECT input.id FROM unnest(pending_ids) AS input(id)
      WHERE NOT EXISTS (SELECT 1 FROM created WHERE created.id = input.id)
    ) INTO pending_ids;

    IF cardinality(pending_ids) > 0 THEN
      -- lock-reason: prevents orphan cleanup from deleting reused roots before the live write.
      -- Writer: cleanupRetainedIdentityRoots. Retry roots that cleanup removed before the pin.
      WITH pinned AS (
        SELECT id FROM retained_rss_feed_item_identities
        WHERE id = ANY(pending_ids)
        ORDER BY id FOR KEY SHARE
      )
      SELECT ARRAY(
        SELECT input.id FROM unnest(pending_ids) AS input(id)
        WHERE NOT EXISTS (SELECT 1 FROM pinned WHERE pinned.id = input.id)
      ) INTO pending_ids;
    END IF;
  END LOOP;

  PERFORM set_config('app.retained_rss_registered_batch', 'on', true);
  RETURN TRUE;
END;
$$;

CREATE OR REPLACE FUNCTION fn_update_retained_rss_feed_item_batch_scope()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
BEGIN
  IF current_setting('app.retained_rss_registered_batch', true) = 'on' THEN
    PERFORM set_config('app.retained_rss_registered_batch', 'off', true);
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER trigger_register_retained_rss_feed_item_identity
BEFORE INSERT ON rss_feed_items
FOR EACH ROW WHEN (current_setting('app.retained_rss_registered_batch', true) IS DISTINCT FROM 'on')
EXECUTE FUNCTION fn_register_retained_identity('rss_feed_item');

-- Statement scope includes conflict-only inserts and is rolled back on a statement error.
-- A second data-modifying CTE inserting into rss_feed_items in the same statement skips row
-- registration and fails with 23503 for IDs outside the registered batch.
CREATE TRIGGER trigger_clear_retained_rss_feed_item_batch
AFTER INSERT ON rss_feed_items
FOR EACH STATEMENT EXECUTE FUNCTION fn_update_retained_rss_feed_item_batch_scope();

CREATE TABLE IF NOT EXISTS rss_feed_items_default
PARTITION OF rss_feed_items DEFAULT;

-- Recomputes search_vector only when data changes, avoiding a full tsvector
-- rebuild on every unrelated item update (embeddings, language detection).
CREATE OR REPLACE FUNCTION fn_update_rss_feed_items_search_vector()
RETURNS TRIGGER AS $$
BEGIN
  NEW.search_vector :=
    setweight(to_tsvector('voucha_english', COALESCE(NEW.data->>'title', '')), 'A') ||
    setweight(to_tsvector('voucha_english',
      COALESCE(NULLIF(BTRIM(REGEXP_REPLACE(REGEXP_REPLACE(NEW.data->>'content:encodedSnippet', '<[^>]*>', ' ', 'g'), '&nbsp;|&#160;|&#xA0;', ' ', 'gi')), ''), '') || ' ' ||
      COALESCE(NULLIF(BTRIM(REGEXP_REPLACE(REGEXP_REPLACE(NEW.data->>'content:encoded', '<[^>]*>', ' ', 'g'), '&nbsp;|&#160;|&#xA0;', ' ', 'gi')), ''), '') || ' ' ||
      COALESCE(NULLIF(BTRIM(REGEXP_REPLACE(REGEXP_REPLACE(NEW.data->>'contentSnippet', '<[^>]*>', ' ', 'g'), '&nbsp;|&#160;|&#xA0;', ' ', 'gi')), ''), '') || ' ' ||
      COALESCE(NULLIF(BTRIM(REGEXP_REPLACE(REGEXP_REPLACE(NEW.data->>'content', '<[^>]*>', ' ', 'g'), '&nbsp;|&#160;|&#xA0;', ' ', 'gi')), ''), '') || ' ' ||
      COALESCE(NULLIF(BTRIM(REGEXP_REPLACE(REGEXP_REPLACE(NEW.data->>'description', '<[^>]*>', ' ', 'g'), '&nbsp;|&#160;|&#xA0;', ' ', 'gi')), ''), '') || ' ' ||
      COALESCE(NULLIF(BTRIM(REGEXP_REPLACE(REGEXP_REPLACE(NEW.data->>'summary', '<[^>]*>', ' ', 'g'), '&nbsp;|&#160;|&#xA0;', ' ', 'gi')), ''), '') || ' ' ||
      COALESCE(NULLIF(BTRIM(REGEXP_REPLACE(REGEXP_REPLACE(NEW.data->>'media:description', '<[^>]*>', ' ', 'g'), '&nbsp;|&#160;|&#xA0;', ' ', 'gi')), ''), '')
    ), 'D');
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trigger_sync_rss_feed_items_search_vector
BEFORE INSERT OR UPDATE OF data ON rss_feed_items
FOR EACH ROW
EXECUTE FUNCTION fn_update_rss_feed_items_search_vector();

CREATE OR REPLACE TRIGGER trigger_rss_feed_items_updated_at
BEFORE UPDATE ON rss_feed_items
FOR EACH ROW
EXECUTE FUNCTION fn_update_updated_at();

-- for searching items by text
CREATE INDEX IF NOT EXISTS idx_rss_feed_items__search_vector
ON rss_feed_items
USING GIN (search_vector)
WHERE deleted_at IS NULL;

-- stable feed pagination (id is UUIDv7, monotonically increasing)
CREATE INDEX IF NOT EXISTS idx_rss_feed_items__published_at__id
ON rss_feed_items (published_at DESC, id DESC)
WHERE deleted_at IS NULL;

-- find existing embeddings by input hash
CREATE INDEX IF NOT EXISTS idx_rss_feed_items__bedrock_nova_multimodal_v1_input_sha256
ON rss_feed_items (bedrock_nova_multimodal_v1_input_sha256)
WHERE bedrock_nova_multimodal_v1_input_sha256 IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rss_feed_items__gemini_embedding_2_input_sha256
ON rss_feed_items (gemini_embedding_2_input_sha256)
WHERE gemini_embedding_2_input_sha256 IS NOT NULL;

-- index embeddings for similarity search (vector_cosine_ops matches <=> queries)
CREATE INDEX IF NOT EXISTS idx_rss_feed_items__bedrock_nova_multimodal_v1_embedding
ON rss_feed_items USING hnsw (bedrock_nova_multimodal_v1_embedding vector_cosine_ops)
WHERE bedrock_nova_multimodal_v1_embedding IS NOT NULL;

-- index embeddings for similarity search (halfvec_cosine_ops matches <=> queries)
CREATE INDEX IF NOT EXISTS idx_rss_feed_items__gemini_embedding_2_embedding
ON rss_feed_items USING hnsw (gemini_embedding_2_embedding halfvec_cosine_ops)
WHERE gemini_embedding_2_embedding IS NOT NULL;

-- similar-item candidates by published_at window
CREATE INDEX IF NOT EXISTS idx_rss_feed_items__embedding_candidates__published_at__id
ON rss_feed_items (published_at DESC, id DESC)
WHERE deleted_at IS NULL
  AND gemini_embedding_2_embedding IS NOT NULL;

-- find out of date embeddings
CREATE INDEX IF NOT EXISTS idx_rss_feed_items__bedrock_nova_multimodal_v1_to_update
ON rss_feed_items (id)
WHERE (
  bedrock_nova_multimodal_v1_input_sha256 IS NULL
  OR (bedrock_nova_multimodal_v1_input_sha256 != bedrock_nova_multimodal_v1_content_sha256)
);

CREATE INDEX IF NOT EXISTS idx_rss_feed_items__gemini_embedding_2_to_update
ON rss_feed_items (id)
WHERE (
  gemini_embedding_2_input_sha256 IS NULL
  OR (gemini_embedding_2_input_sha256 != gemini_embedding_2_content_sha256)
);

-- for filtering by media type
CREATE INDEX IF NOT EXISTS idx_rss_feed_items__media_type__published
ON rss_feed_items (media_type, published_at DESC, id DESC)
WHERE deleted_at IS NULL;

-- for looking up items by url
CREATE INDEX IF NOT EXISTS idx_rss_feed_items__url_id__id
ON rss_feed_items (url_id, id);

-- One ordered index probe per item-ID partition finds this URL's maximum,
-- including soft-deleted items (the old MAX had no deletion predicate).
-- The always-true url_id predicate is deliberate: only URL-equality lookups imply it, so
-- the planner never offers this index to published_at-range feed walks (it otherwise
-- bitmap-ANDs it with the item pkey in generic plans and abandons the published_at walk).
CREATE INDEX IF NOT EXISTS idx_rss_feed_items__url_id__published_at
ON rss_feed_items (url_id, published_at DESC NULLS LAST)
WHERE url_id IS NOT NULL;

-- The same inlinable query is used by the maintenance trigger and EXPLAIN probes.
CREATE OR REPLACE FUNCTION fn_url_latest_rss_feed_item_published_at(p_url_id UUID)
RETURNS TABLE (published_at TIMESTAMPTZ)
LANGUAGE SQL STABLE AS $$
  SELECT rss_feed_items.published_at
  FROM rss_feed_items
  WHERE rss_feed_items.url_id = p_url_id
  ORDER BY rss_feed_items.published_at DESC NULLS LAST
  LIMIT 1
$$;
COMMENT ON FUNCTION fn_url_latest_rss_feed_item_published_at(UUID) IS 'Returns the newest publication timestamp for one URL with an ordered probe per item-ID partition.';

CREATE OR REPLACE FUNCTION fn_update_url_latest_published_at()
RETURNS TRIGGER LANGUAGE plpgsql AS $$
DECLARE
  affected_url_ids UUID[];
BEGIN
  IF TG_OP = 'INSERT' THEN
    -- Consolidate the statement's inserted publications into one write per URL.
    UPDATE urls
    SET latest_published_at = GREATEST(urls.latest_published_at, inserted.published_at)
    FROM (
      SELECT url_id, MAX(published_at) AS published_at
      FROM inserted_items GROUP BY url_id
    ) inserted
    WHERE urls.id = inserted.url_id;
    RETURN NULL;
  END IF;

  IF TG_OP = 'DELETE' THEN
    SELECT array_agg(DISTINCT url_id) INTO affected_url_ids FROM prior_items;
  ELSE
    SELECT array_agg(DISTINCT affected.url_id) INTO affected_url_ids
    FROM prior_items prior FULL JOIN updated_items updated ON updated.id = prior.id
    CROSS JOIN LATERAL (VALUES (prior.url_id), (updated.url_id)) affected(url_id)
    WHERE affected.url_id IS NOT NULL
      AND (prior.url_id IS DISTINCT FROM updated.url_id
        OR prior.published_at IS DISTINCT FROM updated.published_at);
  END IF;
  IF affected_url_ids IS NULL THEN RETURN NULL; END IF;

  -- This aggregate is best effort: concurrent recomputations use their statement snapshot.
  UPDATE urls
  SET latest_published_at = (
    SELECT published_at FROM fn_url_latest_rss_feed_item_published_at(urls.id)
  )
  WHERE id = ANY(affected_url_ids);
  RETURN NULL;
END;
$$;
COMMENT ON FUNCTION fn_update_url_latest_published_at() IS 'Updates the RSS publication maximum once per affected URL and trigger event, including soft-deleted items; concurrent recomputations are best effort.';
CREATE TRIGGER trigger_sync_url_latest_published_at_insert
AFTER INSERT ON rss_feed_items REFERENCING NEW TABLE AS inserted_items
FOR EACH STATEMENT EXECUTE FUNCTION fn_update_url_latest_published_at();
CREATE TRIGGER trigger_sync_url_latest_published_at_update
AFTER UPDATE ON rss_feed_items REFERENCING OLD TABLE AS prior_items NEW TABLE AS updated_items
FOR EACH STATEMENT EXECUTE FUNCTION fn_update_url_latest_published_at();
CREATE TRIGGER trigger_sync_url_latest_published_at_delete
AFTER DELETE ON rss_feed_items REFERENCING OLD TABLE AS prior_items
FOR EACH STATEMENT EXECUTE FUNCTION fn_update_url_latest_published_at();

-- find rss feed items pending language detection
CREATE INDEX IF NOT EXISTS idx_rss_feed_items__lingua_rs_pending
  ON rss_feed_items (id)
  WHERE lingua_rs_input_sha256 IS NULL;

-- rss_category_identities
-------------------------------------------------------------------------------

-- One normalized external category value shared by feed, item, and triage rows.
-- The item row separately retains the first authored spelling for presentation.
CREATE TABLE IF NOT EXISTS rss_category_identities (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  category_text TEXT NOT NULL UNIQUE,
  CONSTRAINT chk_rss_category_identities__normalized_text
    CHECK (category_text <> '' AND category_text = LOWER(TRIM(category_text)))
);

CREATE TRIGGER trigger_assert_rss_category_identity_text_immutable
BEFORE UPDATE OF category_text ON rss_category_identities
FOR EACH ROW WHEN (OLD.category_text IS DISTINCT FROM NEW.category_text)
EXECUTE FUNCTION fn_reject_always('RSS category identity text is immutable');

COMMENT ON TABLE rss_category_identities IS 'Canonical normalized RSS category identities shared across feeds and items.';
COMMENT ON COLUMN rss_category_identities.id IS 'UUIDv7 relational identity of the normalized external category value.';
COMMENT ON COLUMN rss_category_identities.created_at IS 'Creation time derived from the UUIDv7 identity.';
COMMENT ON COLUMN rss_category_identities.category_text IS 'Immutable trimmed, lowercased category value used to resolve external RSS and staff input.';

COMMENT ON TABLE rss_feed_item_guids IS 'RSS feed item identity lookup. Unique per (url_hostname_id, guid): same GUID on same feed domain = same item, regardless of which feed URL discovered it.';
COMMENT ON COLUMN rss_feed_item_guids.guid IS 'The GUID/ID as defined by the RSS feed, for deduplication within the same hostname.';
COMMENT ON COLUMN rss_feed_item_guids.url_hostname_id IS 'The hostname of the RSS feed URL. Combined with guid for dedup: GUIDs are unique per domain, not globally.';
COMMENT ON TABLE rss_feed_items IS 'Partitioned RSS feed item content keyed by rss_feed_item_guids.id.';
COMMENT ON COLUMN rss_feed_items.url_id IS 'The canonical URL for this feed item.';
COMMENT ON COLUMN rss_feed_items.data IS 'Raw JSONB dump of the parsed feed item data.';
COMMENT ON COLUMN rss_feed_items.media_type IS 'Content type: article, audio, or video.';
COMMENT ON COLUMN rss_feed_items.enclosure_url IS 'URL of the media enclosure (podcast audio, video file).';
COMMENT ON COLUMN rss_feed_items.enclosure_media_type_id IS 'MIME type of the enclosure (e.g. audio/mpeg).';
COMMENT ON COLUMN rss_feed_items.enclosure_length IS 'File size of the enclosure in bytes.';
COMMENT ON COLUMN rss_feed_items.duration_seconds IS 'Duration of audio/video content in seconds.';
COMMENT ON COLUMN rss_feed_items.thumbnail_url IS 'URL of a thumbnail image for the item.';
COMMENT ON COLUMN rss_feed_items.video_id IS 'Platform-specific video identifier (e.g. YouTube video ID).';
COMMENT ON COLUMN rss_feed_items.video_platform IS 'Video hosting platform name (e.g. youtube).';
COMMENT ON COLUMN rss_feed_items.has_hacker_news_references IS 'Whether the item has a qualifying Hacker News reference, maintained asynchronously.';
COMMENT ON COLUMN rss_feed_items.published_at IS 'Computed publication timestamp: earliest of feed dates and fetch time.';
COMMENT ON COLUMN rss_feed_items.story_id IS 'FK to the story this item belongs to.';
COMMENT ON COLUMN rss_feed_items.story_locked_at IS 'When set by admin, auto-clustering will not override the story assignment.';
COMMENT ON COLUMN rss_feed_items.votes_snapshot_xmax IS 'Upper transaction-ID boundary of the PostgreSQL snapshot used for the persisted vote-stat aggregate.';
COMMENT ON COLUMN rss_feed_items.votes_snapshot_xip_count IS 'Number of transactions still in progress in that vote-stat snapshot; lower is newer when the snapshot xmax is equal.';

-------------------------------------------------------------------------------
-- rss_feed_item_sources
-------------------------------------------------------------------------------

-- Tracks which RSS feeds contain which items (many-to-many).
-- Same item (same hostname+guid) can appear in multiple feeds from the same domain.
CREATE TABLE IF NOT EXISTS rss_feed_item_sources (
  rss_feed_id UUID NOT NULL REFERENCES rss_feeds ON DELETE CASCADE,
  rss_feed_item_id UUID NOT NULL REFERENCES rss_feed_items ON DELETE CASCADE,
  published_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (rss_feed_id, rss_feed_item_id)
);

COMMENT ON TABLE rss_feed_item_sources IS 'Join table: which RSS feeds contain which items. An item (unique per hostname+guid) can appear in multiple feeds from the same domain.';
COMMENT ON COLUMN rss_feed_item_sources.rss_feed_id IS 'The RSS feed that contains this item.';
COMMENT ON COLUMN rss_feed_item_sources.rss_feed_item_id IS 'The RSS feed item.';
COMMENT ON COLUMN rss_feed_item_sources.created_at IS 'When this feed-to-item association was first observed (during crawl).';
COMMENT ON COLUMN rss_feed_item_sources.published_at IS 'Publication timestamp captured when this feed-to-item association is first observed. Production ingestion applies the item UUIDv7 clamp to this feed payload''s sanitized publication dates and preserves an existing association on conflict.';

-------------------------------------------------------------------------------
-- rss_feed_item_categories
-------------------------------------------------------------------------------

-- feed item categories --> internal topics
-- Categories belong to the item, not to a specific feed-item pair.
CREATE TABLE IF NOT EXISTS rss_feed_item_categories (
  rss_feed_item_id UUID NOT NULL REFERENCES rss_feed_items ON DELETE CASCADE,
  category_identity_id UUID NOT NULL REFERENCES rss_category_identities ON DELETE RESTRICT,
  category_text TEXT NOT NULL, -- first authored spelling from the RSS feed
  topic_id UUID REFERENCES topics ON DELETE SET NULL, -- the internal topic, stored here for lookup
  topic_alias_id UUID REFERENCES topic_aliases ON DELETE RESTRICT, -- valid canonical hashtag, if any

  created_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ DEFAULT CURRENT_TIMESTAMP,

  PRIMARY KEY (rss_feed_item_id, category_identity_id)
);

CREATE OR REPLACE TRIGGER trigger_rss_feed_item_categories_updated_at
BEFORE UPDATE ON rss_feed_item_categories
FOR EACH ROW
EXECUTE FUNCTION fn_update_updated_at();

-- for searching items by topic
CREATE INDEX IF NOT EXISTS idx_rss_feed_item_categories__topic_id
ON rss_feed_item_categories (topic_id, rss_feed_item_id DESC, category_identity_id DESC)
WHERE topic_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rss_feed_item_categories__topic_alias_id
ON rss_feed_item_categories (topic_alias_id, rss_feed_item_id DESC, category_identity_id DESC)
WHERE topic_alias_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rss_feed_item_categories__rss_feed_item_id__mapped
ON rss_feed_item_categories (rss_feed_item_id) INCLUDE (topic_alias_id, category_text)
WHERE topic_alias_id IS NOT NULL;

COMMENT ON INDEX idx_rss_feed_item_categories__rss_feed_item_id__mapped IS 'Bounds mapped hashtag occurrences by content id before joining recent RSS items.';

-- Category-led editorial and count reads need an index beyond the item-led primary key.
CREATE INDEX IF NOT EXISTS idx_rss_feed_item_categories__category_identity_id
ON rss_feed_item_categories (category_identity_id, rss_feed_item_id);

-- Keep the count and rejection on the same row so ingestion, rejection, and restoration
-- update one canonical state even when a category has no unmapped items.
CREATE TABLE IF NOT EXISTS rss_feed_item_unmapped_category_counts (
  category_identity_id UUID PRIMARY KEY REFERENCES rss_category_identities ON DELETE RESTRICT,
  category_text TEXT NOT NULL,
  item_count BIGINT NOT NULL CHECK (item_count >= 0),
  rejected_at TIMESTAMPTZ,
  rejected_by_id UUID REFERENCES users ON DELETE SET NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_rss_feed_item_unmapped_category_counts__normalized_text
    CHECK (category_text <> '' AND category_text = LOWER(TRIM(category_text))),
  CONSTRAINT chk_rss_feed_item_unmapped_category_counts__active_or_rejected
    CHECK (item_count > 0 OR rejected_at IS NOT NULL),
  CONSTRAINT chk_rss_feed_item_unmapped_category_counts__rejection_actor
    CHECK (rejected_at IS NOT NULL OR rejected_by_id IS NULL)
);

-- (-item_count, category_text) makes (item_count DESC, category_text ASC) a uniform (ASC, ASC)
-- B-tree walk so ROW() keyset pagination seeks directly into any tie group without sorting.
CREATE INDEX IF NOT EXISTS idx_rss_feed_item_unmapped_category_counts__rank
  ON rss_feed_item_unmapped_category_counts ((-item_count), category_text)
  WHERE rejected_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_rss_feed_item_unmapped_category_counts__rejected_rank
  ON rss_feed_item_unmapped_category_counts ((-item_count), category_text)
  WHERE rejected_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rss_feed_item_unmapped_category_counts__rejected_by_id
  ON rss_feed_item_unmapped_category_counts (rejected_by_id) WHERE rejected_by_id IS NOT NULL;

CREATE OR REPLACE TRIGGER trigger_rss_feed_item_unmapped_category_counts_updated_at
BEFORE UPDATE ON rss_feed_item_unmapped_category_counts
FOR EACH ROW EXECUTE FUNCTION fn_update_updated_at();

CREATE OR REPLACE FUNCTION fn_project_refresh_rss_feed_item_unmapped_category_count()
RETURNS TRIGGER AS $$
DECLARE
  current_item_count BIGINT;
  is_rejected BOOLEAN;
BEGIN
  IF TG_OP != 'INSERT' AND OLD.topic_id IS NULL THEN
    SELECT item_count, rejected_at IS NOT NULL INTO current_item_count, is_rejected
    FROM rss_feed_item_unmapped_category_counts
    WHERE category_identity_id = OLD.category_identity_id
    FOR UPDATE;

    IF current_item_count = 1 AND NOT is_rejected THEN
      DELETE FROM rss_feed_item_unmapped_category_counts
      WHERE category_identity_id = OLD.category_identity_id;
    ELSIF current_item_count > 0 THEN
      UPDATE rss_feed_item_unmapped_category_counts
      SET item_count = item_count - 1
      WHERE category_identity_id = OLD.category_identity_id;
    END IF;
  END IF;

  IF TG_OP != 'DELETE' AND NEW.topic_id IS NULL THEN
    INSERT INTO rss_feed_item_unmapped_category_counts (
      category_identity_id,
      category_text,
      item_count
    )
    SELECT id, category_text, 1
    FROM rss_category_identities
    WHERE id = NEW.category_identity_id
    ON CONFLICT (category_identity_id) DO UPDATE
    SET item_count = rss_feed_item_unmapped_category_counts.item_count + 1;
  END IF;

  RETURN NULL;
END;
$$ LANGUAGE plpgsql;

CREATE OR REPLACE TRIGGER trigger_refresh_rss_feed_item_unmapped_category_count
AFTER INSERT OR DELETE OR UPDATE OF category_identity_id, topic_id ON rss_feed_item_categories
FOR EACH ROW
EXECUTE FUNCTION fn_project_refresh_rss_feed_item_unmapped_category_count();

COMMENT ON TABLE rss_feed_item_categories IS 'Maps RSS feed item categories to internal topics. Categories belong to the item, not to a specific feed.';
COMMENT ON COLUMN rss_feed_item_categories.rss_feed_item_id IS 'The RSS feed item these categories belong to.';
COMMENT ON COLUMN rss_feed_item_categories.category_identity_id IS 'Canonical normalized category identity; paired with the item id for one row per category.';
COMMENT ON COLUMN rss_feed_item_categories.category_text IS 'The first authored category text from the RSS feed; identity is case-insensitive per item.';
COMMENT ON COLUMN rss_feed_item_categories.topic_id IS 'The mapped internal topic. NULL if not yet mapped.';
COMMENT ON COLUMN rss_feed_item_categories.topic_alias_id IS 'The valid canonical hashtag alias. NULL for non-hashtag RSS labels.';
COMMENT ON TABLE rss_feed_item_unmapped_category_counts IS 'Transactional unmapped RSS item counts and staff rejection state. Zero counts are retained only while rejected.';
COMMENT ON COLUMN rss_feed_item_unmapped_category_counts.category_identity_id IS 'Canonical category identity with unmapped items or a staff rejection.';
COMMENT ON COLUMN rss_feed_item_unmapped_category_counts.category_text IS 'Canonical normalized category text copied from rss_category_identities for sorted rank-index pagination.';
COMMENT ON COLUMN rss_feed_item_unmapped_category_counts.item_count IS 'Number of RSS feed items currently carrying this unmapped category.';
COMMENT ON COLUMN rss_feed_item_unmapped_category_counts.rejected_at IS 'When staff rejected this category from pending triage. NULL for pending categories.';
COMMENT ON COLUMN rss_feed_item_unmapped_category_counts.rejected_by_id IS 'Staff user who rejected this category, when the account is still available.';
COMMENT ON COLUMN rss_feed_item_unmapped_category_counts.updated_at IS 'When the triage row last changed.';

-- Durable outbox for complete category snapshots. The crawler commits this row with the item/source
-- write, so a post-commit queue enqueue failure cannot strand category state indefinitely.
CREATE TABLE IF NOT EXISTS rss_feed_item_category_snapshot_reconciliations (
  rss_feed_item_id UUID PRIMARY KEY CONSTRAINT fk_rss_feed_item_category_snapshot_reconciliations__item REFERENCES rss_feed_items ON DELETE CASCADE,
  change_id UUID NOT NULL DEFAULT uuidv7(),
  categories JSONB NOT NULL,
  generation BIGINT NOT NULL DEFAULT 1 CONSTRAINT chk_rss_feed_item_category_snapshot_reconciliations__generation CHECK (generation > 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_rss_feed_item_category_snapshot_reconciliations__categories CHECK (jsonb_typeof(categories) = 'array')
);

CREATE OR REPLACE TRIGGER trigger_rss_feed_item_category_snapshot_reconcile_updated_at
BEFORE UPDATE ON rss_feed_item_category_snapshot_reconciliations
FOR EACH ROW EXECUTE FUNCTION fn_update_updated_at();

CREATE INDEX IF NOT EXISTS idx_rss_feed_item_category_snapshot_reconciliations__updated_at
ON rss_feed_item_category_snapshot_reconciliations (updated_at, rss_feed_item_id);

COMMENT ON TABLE rss_feed_item_category_snapshot_reconciliations IS 'One coalesced durable desired category snapshot per RSS item; exact-generation acknowledgement deletes successfully reconciled work.';
COMMENT ON COLUMN rss_feed_item_category_snapshot_reconciliations.rss_feed_item_id IS 'RSS feed item whose complete category snapshot must be reconciled.';
COMMENT ON COLUMN rss_feed_item_category_snapshot_reconciliations.change_id IS 'Opaque notification change identity; stable for replay of this snapshot and refreshed on every generation bump, including a new row after acknowledgement.';
COMMENT ON COLUMN rss_feed_item_category_snapshot_reconciliations.categories IS 'Normalized desired RSS category strings, including an empty array when all categories were removed.';
COMMENT ON COLUMN rss_feed_item_category_snapshot_reconciliations.generation IS 'Monotonic fence while this item remains pending; acknowledgement deletes the row and a later snapshot starts a new generation sequence.';
COMMENT ON COLUMN rss_feed_item_category_snapshot_reconciliations.created_at IS 'When this item first entered the durable category snapshot backlog.';
COMMENT ON COLUMN rss_feed_item_category_snapshot_reconciliations.updated_at IS 'When this item category snapshot was most recently replaced.';

-- A completed projection is a real per-item result. Reconcilers write this row before starting
-- their multi-transaction category work and commit it only after that work finishes; a failed
-- attempt rolls the result write back while the durable request remains pending.
CREATE TABLE IF NOT EXISTS rss_feed_item_category_projection_results (
  rss_feed_item_id UUID PRIMARY KEY CONSTRAINT fk_rss_feed_item_category_projection_results__item REFERENCES rss_feed_items ON DELETE CASCADE DEFERRABLE INITIALLY DEFERRED,
  change_id UUID NOT NULL,
  categories JSONB NOT NULL,
  completed_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_rss_feed_item_category_projection_results__categories CHECK (
    jsonb_typeof(categories) = 'array'
    AND NOT jsonb_path_exists(categories, '$[*] ? (@.type() != "string")')
  )
);

COMMENT ON TABLE rss_feed_item_category_projection_results IS 'Last fully completed category projection per RSS item; an unfinished attempt is never committed here.';
COMMENT ON COLUMN rss_feed_item_category_projection_results.rss_feed_item_id IS 'RSS feed item whose category projection finished.';
COMMENT ON COLUMN rss_feed_item_category_projection_results.change_id IS 'Opaque identity of the completed category projection, including direct category writes.';
COMMENT ON COLUMN rss_feed_item_category_projection_results.categories IS 'Normalized category strings used by the last fully completed projection.';
COMMENT ON COLUMN rss_feed_item_category_projection_results.completed_at IS 'Time the category projection last finished successfully.';

-------------------------------------------------------------------------------
-- rss_feed_crawls
-------------------------------------------------------------------------------

-- Crawl history per feed: response code and optional feed payload (partitioned monthly by id)
CREATE TABLE IF NOT EXISTS rss_feed_crawls (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  rss_feed_id UUID NOT NULL REFERENCES rss_feeds ON DELETE CASCADE,
  CHECK (id > rss_feed_id), -- UUIDv7 partition pruning: crawls created after feed
  response_code SMALLINT NOT NULL,
  feed_data JSONB,
  feed_data_sha256 BYTEA,
  redirect_url_id UUID REFERENCES urls ON DELETE SET NULL,
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  CHECK (feed_data_sha256 IS NULL OR OCTET_LENGTH(feed_data_sha256) = 32)
) PARTITION BY RANGE (id);

CREATE INDEX IF NOT EXISTS idx_rss_feed_crawls__rss_feed_id
ON rss_feed_crawls (rss_feed_id, id DESC);

-- Latest complete crawl lookup per feed skips failed and 304 rows that have no payload/hash.
CREATE INDEX IF NOT EXISTS idx_rss_feed_crawls__rss_feed_id_with_payload
ON rss_feed_crawls (rss_feed_id, id DESC)
WHERE feed_data IS NOT NULL AND feed_data_sha256 IS NOT NULL;

-- RI-usable index for the redirect_url_id FK
CREATE INDEX IF NOT EXISTS idx_rss_feed_crawls__redirect_url_id
ON rss_feed_crawls (redirect_url_id)
WHERE redirect_url_id IS NOT NULL;

CREATE TRIGGER trigger_rss_feed_crawls_guard_hard_delete
BEFORE INSERT OR UPDATE OF rss_feed_id ON rss_feed_crawls
FOR EACH ROW EXECUTE FUNCTION fn_reject_rss_feed_child_reference('rss_feed_id');

COMMENT ON TABLE rss_feed_crawls IS 'Append-only crawl history per RSS feed. Monthly RANGE-partitioned by id for retention.';
COMMENT ON COLUMN rss_feed_crawls.rss_feed_id IS 'The feed that was crawled.';
COMMENT ON COLUMN rss_feed_crawls.response_code IS 'HTTP response status code from the crawl.';
COMMENT ON COLUMN rss_feed_crawls.feed_data IS 'Raw JSONB feed payload, if the response was successful.';
COMMENT ON COLUMN rss_feed_crawls.feed_data_sha256 IS 'SHA-256 of the feed payload, for change detection.';
COMMENT ON COLUMN rss_feed_crawls.redirect_url_id IS 'The URL this crawl redirected to, if a 3xx redirect was received.';

-- ==========================================================================
-- 0360-00-00-rss-feed-source-management.sql
-- ============================================================================

COMMENT ON COLUMN url_hostnames.topic_id IS
  'The topic that owns this hostname (primary or additional domain). Many hostnames may share the same topic_id; the primary is identified by topics.hostname_id.';

-- ==========================================================================
-- 0370-00-00-rss-feed-open-source-creation.sql
-- ============================================================================

COMMENT ON COLUMN topics.hostname_id IS 'Primary hostname for this topic. For rss_feed topics, multiple topics may share the same hostname (e.g. a news feed and podcast from the same domain).';

COMMENT ON COLUMN rss_feeds.created_by_id IS 'User who created this RSS feed, used for auto-follow and auto-vote side effects.';

-- ==========================================================================
-- 0420-00-00-explain-analyze-query-indexes.sql
-- ============================================================================

-- Indexes added from EXPLAIN ANALYZE review.

-- RSS item search often starts from rss_feed_items ordered by published_at and
-- checks whether each item belongs to one of a small set of source feeds.
CREATE INDEX IF NOT EXISTS idx_rss_feed_item_sources__item_feed
ON rss_feed_item_sources (rss_feed_item_id, rss_feed_id);

CREATE INDEX IF NOT EXISTS idx_rss_feeds__created_via_oauth_client_id
  ON rss_feeds (created_via_oauth_client_id)
  WHERE created_via_oauth_client_id IS NOT NULL;

-- Current indexes for fresh schema bootstrap.
CREATE INDEX IF NOT EXISTS idx_rss_feed_item_sources__feed_published_item
  ON rss_feed_item_sources (rss_feed_id, published_at DESC, rss_feed_item_id DESC)
  WHERE published_at IS NOT NULL;

CREATE INDEX IF NOT EXISTS idx_rss_feed_item_sources__missing_published_at
  ON rss_feed_item_sources (rss_feed_id, rss_feed_item_id)
  WHERE published_at IS NULL;

CREATE INDEX IF NOT EXISTS rss_feed_items_default_story_id_id_url_id_idx
  ON rss_feed_items_default (story_id, id) INCLUDE (url_id)
  WHERE story_id IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX IF NOT EXISTS idx_rss_feed_items__story_id__id__url_id
  ON ONLY rss_feed_items (story_id, id) INCLUDE (url_id)
  WHERE story_id IS NOT NULL AND deleted_at IS NULL;

ALTER INDEX idx_rss_feed_items__story_id__id__url_id
  ATTACH PARTITION rss_feed_items_default_story_id_id_url_id_idx;

-- Story suppression compares publication tuples independently of the page cursor.
-- ID order alone can rescan older siblings for every chronologically ingested member.
CREATE INDEX IF NOT EXISTS idx_rss_feed_items__story_id__published_at__id
ON rss_feed_items (story_id, published_at DESC, id DESC)
WHERE story_id IS NOT NULL AND deleted_at IS NULL;

CREATE INDEX idx_rss_feed_items__enclosure_media_type_id ON rss_feed_items (enclosure_media_type_id);
