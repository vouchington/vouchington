import type { ReviewLinkedExperience } from '@voucha/types/entities/experience'
import { timestamp } from './data.mts'
import { otherUser, rootPost } from './native-comment-thread-posts.mts'
import { completePostElection, completePostMetrics } from './native-post-data.mts'
import type { ApiFixtureCase } from './types.mts'

const reviewId = '70000000-0000-7000-8000-000000005604'
const slug = 'review-with-linked-experiences'
const applied = {
  id: '70000000-0000-7000-8000-000000005602',
  title: 'Applied',
  lingua_rs_detected_language: null,
}
const untitled = {
  id: '70000000-0000-7000-8000-000000005601',
  title: '',
  lingua_rs_detected_language: 'ar',
}

// Two direct links in the same series each show the latest members, newest first.
const preview = [
  {
    id: '70000000-0000-7000-8000-000000005603',
    title: 'Followed up',
    slug: null,
    declared_language: null,
    lingua_rs_detected_language: null,
  },
  { ...applied, slug: null, declared_language: null },
  { ...untitled, slug: null, declared_language: null },
]
const links = [
  { ...applied, series_preview: preview },
  { ...untitled, series_preview: preview },
] satisfies ReviewLinkedExperience[]

export const nativeReviewLinkedExperiencesApiFixtureCases: ApiFixtureCase[] = [
  {
    id: 'native.posts.review-linked-experiences',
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
        id: reviewId,
        slug,
        post_type: 'review',
        title: 'My card review',
        markdown: 'Here is how my application went.',
        created_by_id: otherUser.id,
        created_by: otherUser,
        clearance_status: 'approved',
        approved_at: timestamp,
        clearance_updated_at: timestamp,
        can_edit_content: false,
        can_delete: false,
        can_lock: false,
      },
      html: '<p>Here is how my application went.</p>',
      author_aside: {
        about_html: '',
        lingua_rs_detected_language: null,
        profile_links: [],
        is_following: false,
      },
      post_election: completePostElection(reviewId, 1),
      post_metrics: completePostMetrics(reviewId, 1),
      election_vote: null,
      communities: {},
      post_hacker_news_references: {},
      review_linked_experiences: links,
    },
    migratedFrom: ['backend/api/v1/posts/__tests__/posts.review-experience-links.test.mts'],
  },
]
