import { timestamp } from './data.mts'
import { otherUser, rootPost } from './native-comment-thread-posts.mts'
import { completePostElection, completePostMetrics } from './native-post-data.mts'
import type { ApiFixtureCase } from './types.mts'

import { referralProgram } from './referral-data.mts'

const postId = '70000000-0000-7000-8000-000000005628'
const slug = 'experience-with-referral'
export const nativeExperienceReferralApiFixtureCases: ApiFixtureCase[] = [
  {
    id: 'native.posts.experience-referral',
    method: 'GET',
    path: `/api/v1/posts/${slug}`,
    route: {
      routeTemplate: '/api/v1/posts/:postIdOrSlug',
      pathParams: { postIdOrSlug: slug },
    },
    auth: 'fixture-user',
    consumers: ['swift-core', 'swift-ui', 'dotnet-core'],
    status: 200,
    body: {
      post: {
        ...rootPost,
        id: postId,
        slug,
        post_type: 'experience',
        structured_data: {
          topic_ids: [referralProgram.id],
          application_date: '2026-06-01',
          outcome_text: 'The credit posted',
        },
        experience_referral_topics: [
          {
            id: referralProgram.id,
            slug: referralProgram.slug,
            topic_type: 'referral_program',
            referral_program_id: null,
            referral_program_slug: null,
          },
        ],
        title: 'My referral credit posted',
        markdown: 'The credit appeared on my statement.',
        created_by_id: otherUser.id,
        created_by: otherUser,
        clearance_status: 'approved',
        approved_at: timestamp,
        clearance_updated_at: timestamp,
        can_edit_content: false,
        can_delete: false,
        can_lock: false,
      },
      html: '<p>The credit appeared on my statement.</p>',
      author_aside: {
        about_html: '',
        lingua_rs_detected_language: null,
        profile_links: [],
        is_following: false,
      },
      post_election: completePostElection(postId, 1),
      post_metrics: completePostMetrics(postId, 1),
      election_vote: null,
      communities: {},
      post_hacker_news_references: {},
    },
    migratedFrom: ['backend/api/v1/posts/__tests__/post.experience-referral-topics.test.mts'],
  },
]
