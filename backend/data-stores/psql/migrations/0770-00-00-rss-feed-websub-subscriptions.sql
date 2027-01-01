CREATE TABLE rss_feed_websub_subscriptions (
  id uuid DEFAULT uuidv7() CONSTRAINT pk_rss_feed_websub_subscriptions PRIMARY KEY,
  rss_feed_id uuid NOT NULL
    CONSTRAINT uq_rss_feed_websub_subscriptions__rss_feed_id UNIQUE
    CONSTRAINT fk_rss_feed_websub_subscriptions__rss_feed_fetch_states
    REFERENCES rss_feed_fetch_states(rss_feed_id) ON DELETE CASCADE,
  hub_url text NOT NULL
    CONSTRAINT chk_rss_feed_websub_subscriptions__hub_url
    CHECK (hub_url LIKE 'https://%' AND char_length(hub_url) <= 2048),
  topic_url text NOT NULL
    CONSTRAINT chk_rss_feed_websub_subscriptions__topic_url
    CHECK (char_length(topic_url) BETWEEN 1 AND 2048),
  secret_ciphertext text NOT NULL
    CONSTRAINT chk_rss_feed_websub_subscriptions__secret_ciphertext
    CHECK (char_length(secret_ciphertext) BETWEEN 1 AND 1024),
  attempt_count integer NOT NULL DEFAULT 0
    CONSTRAINT chk_rss_feed_websub_subscriptions__attempt_count CHECK (attempt_count >= 0),
  next_attempt_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  requested_at timestamptz,
  verified_at timestamptz,
  lease_expires_at timestamptz,
  last_error_message text
    CONSTRAINT chk_rss_feed_websub_subscriptions__last_error_message
    CHECK (char_length(last_error_message) BETWEEN 1 AND 1024),
  created_at timestamptz GENERATED ALWAYS AS (uuid_extract_timestamp(id)) VIRTUAL,
  updated_at timestamptz NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT chk_rss_feed_websub_subscriptions__lease
    CHECK ((verified_at IS NULL) = (lease_expires_at IS NULL))
);

CREATE INDEX idx_rss_feed_websub_subscriptions__due
  ON rss_feed_websub_subscriptions (next_attempt_at, id);

CREATE TRIGGER trigger_rss_feed_websub_subscriptions_updated_at
BEFORE UPDATE ON rss_feed_websub_subscriptions
FOR EACH ROW EXECUTE FUNCTION fn_update_updated_at();

COMMENT ON TABLE rss_feed_websub_subscriptions IS 'Our WebSub subscription to the hub a crawled feed advertises. Read by the hub callback and the renewal sweep. Separate from rss_feed_fetch_states because few feeds have a hub and its id is the callback URL.
Retention window: while the feed is enabled and advertises a hub.
Retention owner: feed crawl, and cascade from rss_feed_fetch_states when the feed is disabled or deleted.';
COMMENT ON COLUMN rss_feed_websub_subscriptions.id IS 'Identity in the callback URL. Replaced when the hub or topic changes, so callbacks for the old subscription answer 410.';
COMMENT ON COLUMN rss_feed_websub_subscriptions.rss_feed_id IS 'Enabled feed that a delivery causes us to fetch.';
COMMENT ON COLUMN rss_feed_websub_subscriptions.hub_url IS 'Hub that receives subscription requests. HTTPS only, because requests carry the secret.';
COMMENT ON COLUMN rss_feed_websub_subscriptions.topic_url IS 'Topic exactly as the publisher wrote it. The hub repeats it when it verifies the request.';
COMMENT ON COLUMN rss_feed_websub_subscriptions.secret_ciphertext IS 'Encrypted hub.secret that the hub signs deliveries with.';
COMMENT ON COLUMN rss_feed_websub_subscriptions.attempt_count IS 'Requests sent since the hub last verified one. Sets the retry delay.';
COMMENT ON COLUMN rss_feed_websub_subscriptions.next_attempt_at IS 'Earliest time of the next request: a retry, or a renewal before the lease ends.';
COMMENT ON COLUMN rss_feed_websub_subscriptions.requested_at IS 'Time of the latest request. A hub can verify only a recent one.';
COMMENT ON COLUMN rss_feed_websub_subscriptions.verified_at IS 'Time the hub last verified a request. NULL until the first.';
COMMENT ON COLUMN rss_feed_websub_subscriptions.lease_expires_at IS 'Time the hub stops delivering unless renewed.';
COMMENT ON COLUMN rss_feed_websub_subscriptions.last_error_message IS 'Why the latest request failed or was denied. NULL after a verification.';
COMMENT ON COLUMN rss_feed_websub_subscriptions.created_at IS 'Time the hub and topic were discovered.';
COMMENT ON COLUMN rss_feed_websub_subscriptions.updated_at IS 'Last change.';
