import { onGracefulShutdown } from '@data-stores/graceful-shutdown'
import type { PostType } from '@voucha/types/entities/post'
import { EXISTING_FINITE_VALUES } from '../../../test-helpers/existing-finite-values.mts'
import { afterAll, describe, expect, expectTypeOf, it } from 'vitest'
import {
  CONVERTED_FINITE_COLUMNS,
  getFiniteEnumColumnTypes,
  getFiniteEnumLabels,
} from '../../../test-helpers/data-stores/psql/schema-finite-columns.mts'
import { MODERATOR_ACTION_TYPES } from '@ts-shared/utils/moderation-catalogs'

const existingFiniteEnumColumns = [
  {
    table: 'api_keys',
    column: 'type',
    type: 'api_key_types',
    labels: ['rss', 'mcp'],
  },
  {
    table: 'app_attestation_keys',
    column: 'environment',
    type: 'app_attestation_environments',
    labels: ['production', 'development'],
  },
  {
    table: 'community_application_questions',
    column: 'field_type',
    type: 'community_application_question_field_types',
    labels: ['short_text', 'long_text', 'single_select', 'multi_select', 'checkbox'],
  },
  {
    table: 'copyright_notice_lifecycle_changes',
    column: 'change_type',
    type: 'copyright_notice_lifecycle_change_types',
    labels: [
      'notice_received',
      'supplement_received',
      'appeal_received',
      'counter_notice_received',
      'withdrawal_received',
      'court_or_ccb_hold_received',
      'submission_assessed',
      'appeal_reviewed',
      'counter_notice_reviewed',
      'evidence_artifact_recorded',
      'outbound_correspondence_created',
      'agent_correspondence_approved',
      'email_correspondence_admitted',
      'email_correspondence_rejected',
      'email_intake_manually_associated',
      'provisional_restriction_imposed',
      'mandatory_human_review_completed',
      'restriction_lifted_by_administrator',
      'legal_hold_assessed',
      'legal_hold_resolved',
      'counter_notice_deadline_started',
      'restoration_intent_created',
      'reversal_restoration_intent_created',
      'copyright_action_replayed',
      'delivery_intent_replayed',
      'media_delivery_registry_replayed',
      'restoration_unavailable',
      'restriction_lifted_placement_retained',
      'restoration_authorized_pending_delivery',
      'placement_withheld',
      'placement_restored',
      'guest_capability_issued',
      'guest_capability_revoked',
      'guest_capability_revoked_by_withdrawal',
    ],
  },
  {
    table: 'eval_attempts',
    column: 'error_kind',
    type: 'eval_error_kinds',
    labels: ['provider', 'invalid_output', 'grader', 'spend_cap', 'timeout', 'cancelled'],
  },
  {
    table: 'eval_cases',
    column: 'priority',
    type: 'eval_case_priorities',
    labels: ['critical', 'high', 'medium', 'low'],
  },
  {
    table: 'eval_cases',
    column: 'source_visibility',
    type: 'eval_source_visibilities',
    labels: ['public', 'restricted', 'private', 'custom'],
  },
  {
    table: 'eval_run_arms',
    column: 'provider',
    type: 'eval_model_providers',
    labels: ['typesafe', 'openai', 'anthropic', 'gemini'],
  },
  {
    table: 'eval_runs',
    column: 'judge_provider',
    type: 'eval_model_providers',
    labels: ['typesafe', 'openai', 'anthropic', 'gemini'],
  },
  {
    table: 'eval_runs',
    column: 'status',
    type: 'eval_run_statuses',
    labels: ['completed', 'failed', 'cancelled'],
  },
  {
    table: 'eval_sets',
    column: 'grader_kind',
    type: 'eval_grader_kinds',
    labels: ['classifier', 'topics', 'story_choice', 'story_post'],
  },
  {
    table: 'follower_distributions',
    column: 'action',
    type: 'follower_distribution_actions',
    labels: ['post_share', 'post_send', 'rss_feed_item_share', 'rss_feed_item_send'],
  },
  {
    table: 'follower_distributions',
    column: 'audience',
    type: 'follower_distribution_audiences',
    labels: ['all_followers', 'selected_followers'],
  },
  {
    table: 'moderation_appeal_lifecycle_changes',
    column: 'change_type',
    type: 'moderation_appeal_lifecycle_change_types',
    labels: [
      'create',
      'ai_draft',
      'edit',
      'approve',
      'send',
      'resolve_accept',
      'resolve_deny',
      'resolve_reduce',
      'dismiss',
    ],
  },
  {
    table: 'moderation_appeals',
    column: 'post_removal_kind',
    type: 'moderation_appeal_post_removal_kinds',
    labels: ['platform', 'community'],
  },
  {
    table: 'moderation_media_reveals',
    column: 'surface',
    type: 'moderation_media_reveal_surfaces',
    labels: ['mod_queue', 'review_queue', 'reports', 'post_page'],
  },
  {
    table: 'moderator_actions',
    column: 'action_type',
    type: 'moderator_action_types',
    labels: MODERATOR_ACTION_TYPES,
  },
  {
    table: 'podcast_shows',
    column: 'itunes_type',
    type: 'podcast_itunes_types',
    labels: ['episodic', 'serial'],
  },
  {
    table: 'post_topic_recommendations',
    column: 'topic_type',
    type: 'post_topic_recommendation_topic_types',
    labels: ['topic', 'referral_program', 'card'],
  },
  {
    table: 'review_dispute_lifecycle_changes',
    column: 'change_type',
    type: 'review_dispute_lifecycle_change_types',
    labels: [
      'create',
      'ai_draft',
      'edit',
      'approve',
      'send',
      'resolve_remove',
      'resolve_annotate',
      'dismiss',
    ],
  },
  {
    table: 'topic_alias_category_mapping_reconciliations',
    column: 'phase',
    type: 'topic_alias_category_reconciliation_phases',
    labels: [
      'rss_item_categories',
      'rss_item_text_categories',
      'rss_feed_text_categories',
      'completed',
    ],
  },
  {
    table: 'users',
    column: 'moderation_email_cadence',
    type: 'moderation_email_cadences',
    labels: ['daily', 'selected_days', 'weekly'],
  },
] as const

const finiteEnumColumns = [
  ...new Map(
    [
      ...existingFiniteEnumColumns.map(definition => ({ ...definition, isArray: false })),
      ...CONVERTED_FINITE_COLUMNS,
    ].map(definition => [`${definition.table}.${definition.column}`, definition]),
  ).values(),
]
const finiteEnumTypes = [
  ...new Map(finiteEnumColumns.map(definition => [definition.type, definition])).values(),
]

describe('PostgreSQL finite enums', () => {
  afterAll(async () => {
    await onGracefulShutdown('SIGTERM')
  })

  it('uses named enums for finite domain columns', async () => {
    const rows = await getFiniteEnumColumnTypes(
      finiteEnumColumns.map(definition => `${definition.table}.${definition.column}`),
    )

    expect(rows.toSorted((left, right) => left.column_key.localeCompare(right.column_key))).toEqual(
      finiteEnumColumns
        .map(definition => ({
          column_key: `${definition.table}.${definition.column}`,
          type_name: definition.isArray ? `_${definition.type}` : definition.type,
        }))
        .toSorted((left, right) => left.column_key.localeCompare(right.column_key)),
    )
  })

  it('matches PostType to the migrated post_types enum', async () => {
    const labels = EXISTING_FINITE_VALUES.post_types
    expectTypeOf<(typeof labels)[number]>().toEqualTypeOf<PostType>()

    expect(await getFiniteEnumLabels(['post_types'])).toEqual([{ type_name: 'post_types', labels }])
  })

  it('keeps each finite domain enum label set exact', async () => {
    const rows = await getFiniteEnumLabels(finiteEnumTypes.map(definition => definition.type))

    expect(rows).toEqual(
      finiteEnumTypes
        .map(definition => ({ type_name: definition.type, labels: [...definition.labels] }))
        .toSorted((left, right) => left.type_name.localeCompare(right.type_name)),
    )
  })
})
