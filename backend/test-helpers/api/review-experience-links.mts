import { createRequest } from './server.mts'
import {
  CONTRIBUTING_USER_AGE_MS,
  approveTestPost,
  createTestTopic,
  createTestUserWithAge,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { createPost } from '../../services/posts/create.mts'

export async function createLinkedReview() {
  const editor = createRequest()
  const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
  const [topic] = await Promise.all([
    createTestTopic({ user: author }),
    editor.authenticateAs(author),
  ])
  const experience = {
    post_type: 'experience',
    title: 'A first-hand experience',
    markdown: 'I received a response the following week.',
    experience_template_key: null,
    structured_data: {
      topic_ids: [topic.id],
      outcome_text: 'Received a response',
      application_date: '2026-11-01',
    },
  } as const

  const [first, second] = await Promise.all([
    createPost(author, WEB_PROVENANCE, experience),
    createPost(author, WEB_PROVENANCE, { ...experience, title: 'A later experience' }),
  ])
  const created = await editor
    .post('/api/v1/posts')
    .send({
      post_type: 'review',
      title: 'A review based on two experiences',
      markdown:
        'Both responses arrived within a week, and the instructions prepared me for each step. I could check the application status without calling. The confirmation emails made it easy to keep track of the documents I submitted and the next deadline.',
      review_topic_ratings: [{ topic_id: topic.id, rating: 4 }],
      review_experience_ids: [first.id, second.id],
    })
    .expect(201)
  await Promise.all([first.id, second.id, created.body.post.id].map(id => approveTestPost(id)))
  const path = `/api/v1/posts/${created.body.post.id}`
  const visitor = createRequest()

  return {
    reviewId: created.body.post.id,
    author,
    editor,
    visitor,
    experience,
    first,
    second,
    path,
  }
}
