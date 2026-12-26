-- Keep the historical migration checksums and rename each stored value in place.
-- squawk-ignore renaming-object -- The prelaunch cutover replaces the schema and its callers together.
ALTER TYPE post_types RENAME VALUE 'data_point' TO 'experience';
-- squawk-ignore renaming-object -- The prelaunch cutover replaces the enum and its callers together.
ALTER TYPE contribution_policy_sources RENAME VALUE 'data_point' TO 'experience';

-- squawk-ignore renaming-column -- The prelaunch cutover replaces the schema and its callers together.
ALTER TABLE posts RENAME COLUMN data_point_vertical TO experience_template_key;
-- squawk-ignore renaming-object -- The prelaunch cutover replaces the schema and its callers together.
ALTER TABLE posts RENAME CONSTRAINT chk_data_point_vertical_consistency TO chk_experience_template_key_consistency;
-- squawk-ignore renaming-object -- The prelaunch cutover replaces the schema and its callers together.
ALTER INDEX idx_posts__data_point_vertical RENAME TO idx_posts__experience_template_key;
-- squawk-ignore renaming-object -- The prelaunch cutover replaces the schema and its callers together.
ALTER INDEX idx_posts__data_point_vertical__votes_score_sort__id RENAME TO idx_posts__experience_template_key__votes_score_sort__id;
-- squawk-ignore renaming-object -- The prelaunch cutover replaces the schema and its callers together.
ALTER INDEX idx_posts__data_point_result__positive__id RENAME TO idx_posts__experience_result__positive__id;
-- squawk-ignore renaming-object -- The prelaunch cutover replaces the schema and its callers together.
ALTER INDEX idx_posts__data_point_credit_score_range__positive__id RENAME TO idx_posts__experience_credit_score_range__positive__id;

-- squawk-ignore renaming-table -- The prelaunch cutover replaces the schema and its callers together.
ALTER TABLE post_data_point_topics RENAME TO post_experience_topics;
-- squawk-ignore renaming-object -- The prelaunch cutover replaces the schema and its callers together.
ALTER TABLE post_experience_topics RENAME CONSTRAINT post_data_point_topics_pkey TO post_experience_topics_pkey;
-- squawk-ignore renaming-object -- The prelaunch cutover replaces the schema and its callers together.
ALTER TABLE post_experience_topics RENAME CONSTRAINT post_data_point_topics_post_id_fkey TO post_experience_topics_post_id_fkey;
-- squawk-ignore renaming-object -- The prelaunch cutover replaces the schema and its callers together.
ALTER TABLE post_experience_topics RENAME CONSTRAINT post_data_point_topics_topic_id_fkey TO post_experience_topics_topic_id_fkey;
-- squawk-ignore renaming-object -- The prelaunch cutover replaces the schema and its callers together.
ALTER TABLE post_experience_topics RENAME CONSTRAINT post_data_point_topics_order_index_check TO post_experience_topics_order_index_check;
-- squawk-ignore renaming-object -- The prelaunch cutover replaces the schema and its callers together.
ALTER TRIGGER trigger_post_data_point_topics_updated_at ON post_experience_topics RENAME TO trigger_post_experience_topics_updated_at;
-- squawk-ignore renaming-object -- The prelaunch cutover replaces the schema and its callers together.
ALTER INDEX idx_post_data_point_topics__topic_id RENAME TO idx_post_experience_topics__topic_id;

DO $$
DECLARE
  child record;
BEGIN
  -- Existing databases have the partitions already. Fresh databases create them after fixed migrations.
  FOR child IN
    SELECT relid::regclass AS old_name, replace(c.relname, 'post_data_point_topics', 'post_experience_topics') AS new_name
    FROM pg_partition_tree('post_experience_topics') parts
    JOIN pg_class c ON c.oid = parts.relid
    WHERE parts.level > 0 AND starts_with(c.relname, 'post_data_point_topics_')
  LOOP
    EXECUTE format('ALTER TABLE %s RENAME TO %I', child.old_name, child.new_name);
  END LOOP;
END $$;

-- squawk-ignore renaming-column -- The prelaunch cutover replaces the schema and its callers together.
ALTER TABLE communities RENAME COLUMN should_allow_data_point_posts TO should_allow_experience_posts;
-- squawk-ignore renaming-column -- The prelaunch cutover replaces the schema and its callers together.
ALTER TABLE growth_metric_daily_totals RENAME COLUMN data_point_count TO experience_count;
-- squawk-ignore renaming-object -- The prelaunch cutover replaces the schema and its callers together.
ALTER TABLE growth_metric_daily_totals RENAME CONSTRAINT growth_metric_daily_totals_data_point_count_check TO growth_metric_daily_totals_experience_count_check;

-- PostgreSQL cannot rename an output column through CREATE OR REPLACE VIEW.
-- squawk-ignore renaming-column -- The prelaunch cutover replaces the schema and its callers together.
ALTER VIEW IF EXISTS view_posts RENAME COLUMN data_point_vertical TO experience_template_key;

COMMENT ON TABLE individual_financial_profiles IS 'Self-reported financial profile used to pre-fill experience submission forms.';
COMMENT ON TABLE posts IS 'User-generated posts: discussions, reviews, experiences, recommendations, stories, and comments. RANGE-partitioned by id.';
COMMENT ON COLUMN posts.post_type IS 'Discriminator: discussion, review, experience, topic_recommendation, comment, story, link, article, or blog_post.';
COMMENT ON COLUMN posts.experience_template_key IS 'Discriminator for the structured experience schema (credit_card, bank_account). NULL for non-experience posts.';
COMMENT ON COLUMN posts.structured_data IS 'Structured JSONB payload for experience posts. Schema is determined by experience_template_key.';
COMMENT ON TABLE post_explicit_topic_categories IS 'Explicit topic categories authored for a post, independent of relation votes and structured experience topics.';
COMMENT ON TABLE post_experience_topics IS 'Subject topics for experience posts. An experience can be about multiple topics (e.g., approved for a specific credit card).';
COMMENT ON COLUMN post_experience_topics.post_id IS 'The experience post this topic belongs to.';
COMMENT ON COLUMN post_experience_topics.topic_id IS 'The topic this experience is about.';
COMMENT ON COLUMN post_experience_topics.order_index IS 'Display order of this topic within the experience (0-based).';
COMMENT ON COLUMN communities.should_allow_experience_posts IS 'When true, active community members can create experience posts in this community.';
COMMENT ON COLUMN growth_metric_daily_totals.experience_count IS 'Non-deleted experience posts created on this day.';

-- Digests persist their count payload. Migrate the stored key together with its check.
ALTER TABLE notifications DROP CONSTRAINT chk_notifications__params_shape;

UPDATE notifications
SET params = (params - 'data_points') || jsonb_build_object('experiences', params -> 'data_points')
WHERE kind = 'community_activity_digest';

-- squawk-ignore constraint-missing-not-valid -- Validate the rewritten digest rows during the prelaunch cutover.
ALTER TABLE notifications ADD CONSTRAINT chk_notifications__params_shape CHECK (
  jsonb_typeof(params) = 'object'
  AND octet_length(params::text) <= 2048
  AND CASE kind
    WHEN 'referral_signup' THEN params ?& ARRAY['referral_count']
      AND params - 'referral_count' = '{}'::jsonb
      AND jsonb_typeof(params -> 'referral_count') = 'number'
    WHEN 'community_invitation' THEN params - 'community' - 'username' = '{}'::jsonb
      AND params ?& ARRAY['community', 'username']
      AND jsonb_typeof(params -> 'community') = 'string'
      AND jsonb_typeof(params -> 'username') = 'string'
    WHEN 'community_role_changed' THEN params ?& ARRAY['from_role', 'to_role']
      AND params - 'from_role' - 'to_role' = '{}'::jsonb
      AND params ->> 'from_role' IN ('owner', 'moderator', 'member')
      AND params ->> 'to_role' IN ('owner', 'moderator', 'member')
      AND jsonb_typeof(params -> 'from_role') = 'string'
      AND jsonb_typeof(params -> 'to_role') = 'string'
    WHEN 'community_activity_digest' THEN params ?& ARRAY[
        'community_count', 'joins', 'departures', 'discussions', 'reviews', 'experiences',
        'comments', 'active_posters', 'total_members', 'moderation_workload']
      AND params - 'community_count' - 'joins' - 'departures' - 'discussions' - 'reviews'
        - 'experiences' - 'comments' - 'active_posters' - 'total_members'
        - 'moderation_workload' - 'top_discussion_replies' = '{}'::jsonb
      AND jsonb_typeof(params -> 'community_count') = 'number'
      AND jsonb_typeof(params -> 'joins') = 'number'
      AND jsonb_typeof(params -> 'departures') = 'number'
      AND jsonb_typeof(params -> 'discussions') = 'number'
      AND jsonb_typeof(params -> 'reviews') = 'number'
      AND jsonb_typeof(params -> 'experiences') = 'number'
      AND jsonb_typeof(params -> 'comments') = 'number'
      AND jsonb_typeof(params -> 'active_posters') = 'number'
      AND jsonb_typeof(params -> 'total_members') = 'number'
      AND jsonb_typeof(params -> 'moderation_workload') = 'number'
      AND (NOT params ? 'top_discussion_replies'
        OR jsonb_typeof(params -> 'top_discussion_replies') = 'number')
    WHEN 'membership_duplicate_cancelled' THEN params ?& ARRAY['plan']
      AND params - 'plan' = '{}'::jsonb
      AND params ->> 'plan' IN ('plus', 'pro')
      AND jsonb_typeof(params -> 'plan') = 'string'
    WHEN 'copyright_status_update' THEN params - 'ai_assisted' = '{}'::jsonb
      AND (NOT params ? 'ai_assisted' OR params -> 'ai_assisted' = 'true'::jsonb)
    ELSE params = '{}'::jsonb
  END
);
