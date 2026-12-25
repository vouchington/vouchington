-- What Vouchington has told other ActivityPub servers, so an edit, a deletion or a member leaving can be
-- sent to the servers that hold a copy.

CREATE TABLE IF NOT EXISTS activitypub_post_publications (
  post_id UUID PRIMARY KEY REFERENCES posts ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users ON DELETE CASCADE,
  activity_id UUID NOT NULL,
  content_sha256 BYTEA NOT NULL CHECK (octet_length(content_sha256) = 32),
  revised_at TIMESTAMPTZ,
  withdrawn_at TIMESTAMPTZ,
  distributed_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT CURRENT_TIMESTAMP
) PARTITION BY RANGE (post_id);

CREATE TABLE IF NOT EXISTS activitypub_post_publications_default
  PARTITION OF activitypub_post_publications DEFAULT;

CREATE OR REPLACE TRIGGER trigger_activitypub_post_publications_updated_at
BEFORE UPDATE ON activitypub_post_publications
FOR EACH ROW
EXECUTE FUNCTION fn_update_updated_at();

CREATE INDEX IF NOT EXISTS idx_activitypub_post_publications__user_id__post_id
  ON activitypub_post_publications (user_id, post_id);
CREATE INDEX IF NOT EXISTS idx_activitypub_post_publications__undistributed
  ON activitypub_post_publications (post_id) WHERE distributed_at IS NULL;

COMMENT ON TABLE activitypub_post_publications IS 'One row per post sent to other ActivityPub servers. Kept as long as the post, so a withdrawn post is never published again: servers refuse a deleted object id.';
COMMENT ON COLUMN activitypub_post_publications.post_id IS 'The published post. Its object id on other servers is /ap/posts/<post_id>.';
COMMENT ON COLUMN activitypub_post_publications.user_id IS 'The author whose actor signs every activity about the post. Outlives the author link on the post.';
COMMENT ON COLUMN activitypub_post_publications.activity_id IS 'Id of the latest activity about the post: a Create, an Update once revised_at is set, or a Delete once withdrawn_at is set.';
COMMENT ON COLUMN activitypub_post_publications.content_sha256 IS 'Hash of the published title, excerpt and link. A change that leaves it equal sends nothing.';
COMMENT ON COLUMN activitypub_post_publications.revised_at IS 'When the latest edit was published. NULL = never edited since publication.';
COMMENT ON COLUMN activitypub_post_publications.withdrawn_at IS 'When the deletion was recorded, before any server is told. Final.';
COMMENT ON COLUMN activitypub_post_publications.distributed_at IS 'When every delivery job of the latest activity was enqueued. NULL rows are resumed by the recovery schedule.';

CREATE TABLE IF NOT EXISTS activitypub_recipient_inboxes (
  id UUID PRIMARY KEY DEFAULT uuidv7(),
  user_id UUID NOT NULL REFERENCES users ON DELETE CASCADE,
  inbox_url TEXT NOT NULL CHECK (char_length(inbox_url) BETWEEN 1 AND 2048),
  created_at TIMESTAMPTZ GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL
);

CREATE UNIQUE INDEX IF NOT EXISTS idx_activitypub_recipient_inboxes__user_id__inbox_url
  ON activitypub_recipient_inboxes (user_id, inbox_url);
CREATE INDEX IF NOT EXISTS idx_activitypub_recipient_inboxes__user_id__id
  ON activitypub_recipient_inboxes (user_id, id);

COMMENT ON TABLE activitypub_recipient_inboxes IS 'Servers that were sent something in a member''s name, including those with no follower left. Edits, deletions and the final account deletion go to all of them; a row is removed once its server has been told that the member left, or is given up 30 days after the member left.';
COMMENT ON COLUMN activitypub_recipient_inboxes.user_id IS 'The member whose posts or follow replies the server received.';
COMMENT ON COLUMN activitypub_recipient_inboxes.inbox_url IS 'The shared inbox of the server, or the follower''s own inbox where the server has no shared one.';

CREATE INDEX IF NOT EXISTS idx_users__fediverse_departed
  ON users (id) WHERE NOT is_fediverse_federation_enabled AND fediverse_federation_changed_at IS NOT NULL;
