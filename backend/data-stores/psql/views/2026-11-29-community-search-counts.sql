-- squawk-ignore ban-drop-view -- PostgreSQL cannot replace a materialized view in place.
DROP MATERIALIZED VIEW IF EXISTS mv_community_search_counts;

CREATE MATERIALIZED VIEW mv_community_search_counts AS
WITH members AS (
  SELECT community_id, count(*)::int AS member_count
  FROM community_members
  WHERE removed_at IS NULL
  GROUP BY community_id
), proxy_follows AS (
  SELECT object_id AS community_id, count(*)::int AS proxy_follow_count
  FROM relation__user__proxy_follow__community
  WHERE deleted_at IS NULL
  GROUP BY object_id
), proxy_mutes AS (
  SELECT object_id AS community_id, count(*)::int AS proxy_mute_count
  FROM relation__user__proxy_mute__community
  WHERE deleted_at IS NULL
  GROUP BY object_id
), list_items AS (
  SELECT community_id, count(*)::int AS list_item_count
  FROM (
    SELECT community_id FROM community_list_topics WHERE removed_at IS NULL
    UNION ALL
    SELECT community_id FROM community_list_rss_feeds WHERE removed_at IS NULL
    UNION ALL
    SELECT community_id FROM community_list_posts WHERE removed_at IS NULL
    UNION ALL
    SELECT community_id FROM community_list_url_hostnames WHERE removed_at IS NULL
    UNION ALL
    SELECT community_id FROM community_list_urls WHERE removed_at IS NULL
  ) active_items
  GROUP BY community_id
)
SELECT c.id AS community_id,
  COALESCE(members.member_count, 0) AS member_count,
  COALESCE(members.member_count, 0) + COALESCE(classifier.boost, 0) AS discovery_score,
  COALESCE(proxy_follows.proxy_follow_count, 0) AS proxy_follow_count,
  COALESCE(proxy_mutes.proxy_mute_count, 0) AS proxy_mute_count,
  COALESCE(proxy_follows.proxy_follow_count, 0) + COALESCE(proxy_mutes.proxy_mute_count, 0)
    AS virtual_subscription_count,
  COALESCE(list_items.list_item_count, 0) AS list_item_count
FROM communities c
LEFT JOIN view_community_classifier_boosts classifier ON classifier.community_id = c.id
LEFT JOIN members ON members.community_id = c.id
LEFT JOIN proxy_follows ON proxy_follows.community_id = c.id
LEFT JOIN proxy_mutes ON proxy_mutes.community_id = c.id
LEFT JOIN list_items ON list_items.community_id = c.id;

CREATE UNIQUE INDEX idx_mv_community_search_counts__community_id
  ON mv_community_search_counts (community_id);
CREATE INDEX idx_mv_community_search_counts__members
  ON mv_community_search_counts (member_count DESC, community_id DESC);
CREATE INDEX idx_mv_community_search_counts__discovery
  ON mv_community_search_counts (discovery_score DESC, community_id DESC);
CREATE INDEX idx_mv_community_search_counts__virtual_subscriptions
  ON mv_community_search_counts (virtual_subscription_count DESC, community_id DESC);
CREATE INDEX idx_mv_community_search_counts__listed_virtual_subscriptions
  ON mv_community_search_counts (virtual_subscription_count DESC, community_id DESC)
  WHERE list_item_count > 0;

COMMENT ON MATERIALIZED VIEW mv_community_search_counts IS
  'Scheduled all-time community search counts and ranks. Readers apply current community eligibility.';
COMMENT ON COLUMN mv_community_search_counts.community_id IS 'Community whose search counts are aggregated.';
COMMENT ON COLUMN mv_community_search_counts.member_count IS 'Active members at refresh time.';
COMMENT ON COLUMN mv_community_search_counts.proxy_follow_count IS 'Active proxy follows at refresh time.';
COMMENT ON COLUMN mv_community_search_counts.proxy_mute_count IS 'Active proxy mutes at refresh time.';
COMMENT ON COLUMN mv_community_search_counts.virtual_subscription_count IS 'Active proxy follows plus proxy mutes at refresh time.';
COMMENT ON COLUMN mv_community_search_counts.list_item_count IS 'Active items across all five community list relations at refresh time.';
COMMENT ON COLUMN mv_community_search_counts.discovery_score IS 'Member count plus the active classifier slot boost at refresh time.';
