import type { ApiFixtureCase } from './types.mts'
import { community, pageInfo, timestamp } from './web-community-data.mts'

const fixtureId = (suffix: number) => `70000000-0000-7000-8000-${String(suffix).padStart(12, '0')}`

const user = {
  __entity_type: 'user',
  id: fixtureId(9842),
  username: 'fixture-moderator',
  use_display_name_from: 'username',
  display_account: null,
  profile_image_id: null,
  profile_image_placement: null,
  roles: [],
  account_type: 'official',
  markdown: '',
  verification_status: null,
  is_verified_badge_visible: null,
  public_verified_name_display: null,
  verified_display_name: null,
  lingua_rs_detected_language: null,
}
const automodUser = { ...user, id: fixtureId(9843), username: 'automod' }
const rootPostId = fixtureId(9844)
const commentSourceKey = `agent_moderation:${fixtureId(9845)}`

const post = (suffix: number, facts: Record<string, unknown>) => ({
  id: fixtureId(suffix),
  post_type: 'discussion',
  title_state: 'shown',
  title: null,
  declared_language: null,
  lingua_rs_detected_language: null,
  can_open: false,
  slug: null,
  root_post_id: null,
  root_post_type: null,
  root_slug: null,
  reinstate_source_key: null,
  ...facts,
})

/** One history entry per state of the post it names. */
const rows = [
  {
    // The rule's removal was reinstated, then a platform agent's flag withdrew the viewer's own post.
    post: post(9850, {
      title: 'Un titre en français',
      declared_language: 'fr',
      can_open: true,
      slug: 'un-titre-en-francais',
      reinstate_source_key: `agent_moderation:${fixtureId(9860)}`,
    }),
    actionId: fixtureId(9870),
    actionType: 'remove',
    actor: automodUser,
    rule: { rule_text: 'No adverts.' },
  },
  {
    // The usual rule removal: the moderator cannot open the post, and can reinstate it.
    post: post(9851, {
      title: 'Removed by a rule',
      reinstate_source_key: `community_prompt:${fixtureId(9861)}`,
    }),
    actionId: fixtureId(9871),
    actionType: 'remove',
    actor: automodUser,
    rule: { rule_text: 'No referral links.' },
  },
  {
    // The removal was kept, and the rule was reworded since.
    post: post(9852, { title: 'Removed by a rule that changed' }),
    actionId: fixtureId(9872),
    actionType: 'remove',
    actor: automodUser,
    rule: { rule_text: null },
  },
  {
    post: post(9853, { title_state: 'deleted' }),
    actionId: fixtureId(9873),
    actionType: 'remove',
    actor: user,
  },
  {
    post: post(9854, { title_state: 'unavailable' }),
    actionId: fixtureId(9874),
    actionType: 'reject',
    actor: user,
  },
  {
    post: post(9855, {
      post_type: 'comment',
      can_open: true,
      slug: 'removed-comment',
      root_post_id: rootPostId,
      root_post_type: 'discussion',
      root_slug: 'discussion-with-a-removed-comment',
      reinstate_source_key: commentSourceKey,
    }),
    actionId: fixtureId(9875),
    actionType: 'remove',
    actor: user,
  },
]

const consumers: ApiFixtureCase['consumers'] = ['swift-core', 'swift-ui', 'dotnet-core']

/** The posts, rules and Reinstate of community moderation history (vouchington-clients#1072). */
export const nativeCommunityModlogPostApiFixtureCases: ApiFixtureCase[] = [
  {
    id: 'native.communities.modlog.posts',
    consumers,
    pending: true,
    method: 'GET',
    path: `/api/v1/communities/${community.slug}/modlog`,
    route: {
      routeTemplate: '/api/v1/communities/:communitySlug/modlog',
      pathParams: { communitySlug: community.slug },
    },
    auth: 'fixture-user',
    status: 200,
    body: {
      results: rows.map(row => ({ __entity_type: 'moderator_action', id: row.actionId })),
      page_info: pageInfo,
      moderator_actions: Object.fromEntries(
        rows.map(row => [
          row.actionId,
          {
            id: row.actionId,
            community_id: community.id,
            moderation_transparency_community_id: community.id,
            actor_user_id: row.actor.id,
            action_type: row.actionType,
            post_id: row.post.id,
            target_user_id: null,
            report_id: null,
            review_dispute_id: null,
            moderation_appeal_id: null,
            community_application_id: null,
            topic_claim_id: null,
            report_integrity_flag_id: null,
            report_abuse_penalty_id: null,
            agent_moderation_id: null,
            oauth_client_id: null,
            user_moderator_note_id: null,
            hostname_crawler_configuration_id: null,
            topic_id: null,
            operation_request_action_id: null,
            queue_name: null,
            scheduled_job_key: null,
            backfill_key: null,
            rss_category_text: null,
            admin_import_batch_id: null,
            reason: null,
            metadata: {},
            created_at: timestamp,
          },
        ]),
      ),
      users: { [user.id]: user, [automodUser.id]: automodUser },
      posts: Object.fromEntries(rows.map(row => [row.post.id, row.post])),
      automod_rules: Object.fromEntries(
        rows.flatMap(row => (row.rule ? [[row.actionId, row.rule]] : [])),
      ),
    },
    migratedFrom: ['backend/api/v1/communities/modlog.mts'],
  },
  {
    // Another platform flag still holds the comment, so this reinstatement only records a label.
    id: 'native.communities.automod-feedback.create.not-applied',
    consumers,
    pending: true,
    method: 'POST',
    path: `/api/v1/communities/${community.slug}/automod/recent-actions/${encodeURIComponent(commentSourceKey)}/feedback`,
    requestBody: { outcome: 'false_positive', action: 'reinstate' },
    route: {
      routeTemplate:
        '/api/v1/communities/:communitySlug/automod/recent-actions/:sourceKey/feedback',
      pathParams: { communitySlug: community.slug, sourceKey: commentSourceKey },
    },
    auth: 'fixture-user',
    status: 201,
    body: {
      feedback: {
        id: fixtureId(9880),
        source_type: 'agent_moderation',
        event_type: 'automod_reviewed',
        label: 'false_positive',
        human_action: 'reinstate',
        reason_code: null,
        note: null,
        label_confidence: 1,
        actor_user_id: user.id,
        community_id: community.id,
        post_id: fixtureId(9855),
        agent_moderation_id: fixtureId(9845),
        moderation_report_id: null,
        moderation_appeal_id: null,
        review_dispute_id: null,
        post_clearance_change_id: null,
        input_sha256: null,
        metadata: {
          source_key: commentSourceKey,
          outcome: 'false_positive',
          source_type: 'agent_moderation',
        },
        applied_action: false,
        created_at: timestamp,
        updated_at: timestamp,
      },
      applied_action: false,
    },
    migratedFrom: ['backend/api/v1/communities/automod-recent-actions.mts'],
  },
]
