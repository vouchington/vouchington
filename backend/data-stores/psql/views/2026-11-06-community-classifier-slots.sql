-- Keep dispatch and discovery on the same entitlement and moderator rules. A removed
-- moderator or archived community leaves a hole, so plan limits apply to eligible positions.
CREATE OR REPLACE VIEW view_community_classifier_slots AS
SELECT target.community_id, target.user_id, target.slot_number, entitlement.plan,
  array_position(ARRAY(
    -- Read the owner's slot-number range before joining eligibility. Otherwise
    -- the planner can start with communities and probe slots for unrelated owners.
    WITH owner_prefix AS MATERIALIZED (
      SELECT community_id, slot_number
      FROM community_classifier_slots
      WHERE user_id = target.user_id AND slot_number <= target.slot_number
    )
    SELECT s.community_id
    FROM owner_prefix s
    JOIN communities c ON c.id = s.community_id
    JOIN community_members cm ON cm.community_id = s.community_id AND cm.user_id = target.user_id
    WHERE cm.removed_at IS NULL AND cm.role IN ('owner', 'moderator')
      AND c.deleted_at IS NULL AND c.archived_at IS NULL
    ORDER BY s.slot_number
    LIMIT 20 -- MAX_CLASSIFIER_SLOTS, the largest configurable plan
  ), target.community_id) AS eligible_position
FROM community_classifier_slots target
LEFT JOIN users u ON u.id = target.user_id AND u.deleted_at IS NULL
LEFT JOIN memberships m ON m.user_id = u.id AND m.projection_ended_at IS NULL
LEFT JOIN view_memberships entitlement ON entitlement.id = m.id
  AND entitlement.status IN ('active', 'past_due');

COMMENT ON VIEW view_community_classifier_slots IS
  'Current allocation and paid plan. A null position means the assignment is ineligible. Compare the one-based position to the current plan limit.';

CREATE OR REPLACE VIEW view_community_classifier_boosts AS
WITH settings AS (
  -- Only the scheduled refresh provides settings. Bootstrap and unconfigured refreshes apply no boost.
  SELECT COALESCE(NULLIF(current_setting('voucha.discovery_boost', true), '')::int, 0) AS boost,
    NULLIF(current_setting('voucha.plus_slots', true), '')::int AS plus_slots,
    NULLIF(current_setting('voucha.pro_slots', true), '')::int AS pro_slots
), boosts AS MATERIALIZED (
  -- Compute eligibility once for the refresh. An inline join can rescan it
  -- for every community in the ranking input.
  SELECT slot.community_id, settings.boost
  FROM view_community_classifier_slots slot CROSS JOIN settings
  WHERE settings.boost > 0 AND slot.eligible_position <= CASE slot.plan
    WHEN 'plus' THEN settings.plus_slots WHEN 'pro' THEN settings.pro_slots ELSE 0 END
)
SELECT community_id, boost FROM boosts;

COMMENT ON VIEW view_community_classifier_boosts IS
  'Active classifier weights for discovery and trending refreshes. Empty outside a configured refresh transaction.';
