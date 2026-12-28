import type { ToolOutputSchema } from '@vouchington/mcp-server/types'
import {
  array,
  boolean,
  changeComponent,
  component,
  map,
  moderatorAction,
  modlogPost,
  nullOr,
  number,
  object,
  pageInfo,
  reference,
  restriction,
  text,
  type Schema,
} from './community-moderation-output-parts.mts'

const indexed = (kind: string, field: string, entity: Schema, users = false) =>
  object({
    results: array(reference(kind)),
    page_info: pageInfo(),
    [field]: map(entity),
    ...(users ? { users: component('Record_string_PublicUser') } : {}),
  })

const pendingReport = () => {
  const schema = changeComponent(
    'Omit_PendingModerationReport__cursor_created_at_____cursor_report_count_____cursor_severity_rank_',
    {
      escalated_at: nullOr(text),
      escalated_by_id: nullOr(text),
      claim: nullOr(component('ModerationQueueClaim')),
      community_ban_evasion: {
        anyOf: [
          component('CommunityBanEvasionContext'),
          object({ community_id: text, community_slug: text }),
          { type: 'null' },
        ],
      },
    },
    [
      'is_system_generated',
      'target_is_restricted',
      'removed_from_community',
      'target_is_anonymous',
      'post_moderation_context',
      'case_id',
    ],
  )
  return {
    ...schema,
    required: (schema['required'] as string[]).filter(
      key =>
        ![
          'reporter_user_id',
          'reporter_username',
          'reporter_display_name',
          'reporter_is_deleted',
          'note',
          'community_ban_evasion',
          'automatic_judgement_enabled',
        ].includes(key),
    ),
  }
}

const pendingPost = () => {
  const basicUser = component('BasicUser')
  const createdBy = {
    ...basicUser,
    properties: {
      ...(basicUser['properties'] as Record<string, Schema>),
      display_account: nullOr(component('PublicDisplayAccount')),
    },
  }
  return changeComponent('Post', {
    claim: nullOr(component('ModerationQueueClaim')),
    escalated_at: nullOr(text),
    automod_hold: nullOr(object({ rule_id: nullOr(text), rule_text: nullOr(text) })),
    review_version: text,
    is_flagged_by_openai_omni_moderation: nullOr(boolean),
    created_by: nullOr(createdBy),
    updated_by: nullOr(createdBy),
  })
}

const automodActions = () =>
  object({
    automod_actions: array(component('RecentAutomodAction')),
    stats: object({
      total_count: number,
      false_positive_count: number,
      false_positive_rate: number,
    }),
    page_info: object({ has_next_page: boolean, end_cursor: nullOr(text) }),
  })

const modlog = () => {
  const actions = indexed('moderator_action', 'moderator_actions', moderatorAction(), true)
  return object({
    ...(actions['properties'] as Record<string, Schema>),
    posts: map(modlogPost()),
    automod_rules: map(object({ rule_text: nullOr(text) })),
  })
}

export function communityModerationReadOutput(option: string): ToolOutputSchema | null {
  switch (option) {
    case 'list_automod_actions':
      return automodActions()
    case 'list_invites':
      return indexed('community_invite', 'community_invites', component('CommunityInvite'))
    case 'read_moderator_stats':
      return object({
        window: { enum: [30, 90] },
        stats: array(component('ModeratorActionCounts')),
        users: component('Record_string_PublicUser'),
        page_info: pageInfo(),
      })
    case 'read_modlog':
      return modlog()
    case 'list_pending_posts':
      return object(
        {
          results: array(reference('post')),
          page_info: pageInfo(),
          posts: map(pendingPost()),
          posts_metrics: map(component('PostMetrics')),
          post_link_embeds: map(component('ResolvedEmbed')),
        },
        ['results', 'page_info', 'posts', 'posts_metrics', 'post_link_embeds'],
      )
    case 'list_pending_reports':
      return object({
        reports: array(pendingReport()),
        page_info: object({
          has_next_page: boolean,
          has_previous_page: boolean,
          end_cursor: nullOr(text),
          start_cursor: nullOr(text),
        }),
      })
    case 'list_restrictions': {
      return object({
        results: array(reference('community_restriction')),
        page_info: pageInfo(),
        community_restrictions: map(restriction()),
      })
    }
    case 'list_saved_replies':
      return object({ results: array(component('CommunitySavedReply')), page_info: pageInfo() })
    default:
      return null
  }
}
