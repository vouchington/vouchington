import { describe, expect, it } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import {
  approveTestPost,
  CONTRIBUTING_USER_AGE_MS,
  createTestTopic,
  createTestUser,
  createTestUserWithAge,
  insertTestCard,
  WEB_PROVENANCE,
} from '@voucha/test-helpers'
import { createPost } from '@services/posts/create'
import type { PrivateUser } from '@services/users/types'

const examplePdf = Buffer.from('%PDF-1.7\n% example evidence\n%%EOF\n')

async function attachProof(postId: string, author: PrivateUser) {
  const path = `/api/v1/posts/${postId}`
  const proofPath = `${path}/proof`
  const authorRequest = createRequest()
  const adminRequest = createRequest()
  await Promise.all([
    authorRequest.authenticateAs(author),
    createTestUser({ administrator: true }).then(admin => adminRequest.authenticateAs(admin)),
  ])
  await authorRequest
    .post(proofPath)
    .send({ contentBase64: examplePdf.toString('base64') })
    .expect(204)

  const verify = (proofId: string) => adminRequest.post(`${proofPath}/verify`).send({ proofId })
  const expectVerified = (verified: boolean) =>
    adminRequest
      .get(proofPath)
      .expect(200)
      .expect(({ body }) => {
        expect(body).toMatchObject({ hasProof: true, proofVerified: verified })
      })
  const getReview = () => adminRequest.get(proofPath).expect(200)
  const reviewFile = async () => {
    const response = await adminRequest.get(`${proofPath}/file`).expect(200)
    expect(response.body).toEqual(examplePdf)
    const proofId = response.headers['x-proof-id'] as string
    await verify(proofId).expect(204)
    await expectVerified(true)
    return proofId
  }
  return { authorRequest, path, verify, expectVerified, reviewFile, getReview }
}

describe('proof verification follows the post details', () => {
  it('preserves verification for post text and clears it when structured details change', async () => {
    const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const topic = await insertTestCard({ createdById: author.id })
    const submittedDetails = {
      topic_ids: [topic],
      result: 'approved',
      credit_score_range: '740-799',
      currency: 'usd',
      credit_limit: { amount: 1_500_000, currency: 'usd' },
      application_date: '2026-03-15',
    }
    const request = createRequest()
    await request.authenticateAs(author)
    const { body } = await request
      .post('/api/v1/posts')
      .send({
        post_type: 'experience',
        experience_template_key: 'credit_card',
        title: 'My credit card application',
        markdown: 'My application was approved.',
        structured_data: { ...submittedDetails, vertical: 'credit_card', schema_version: 1 },
      })
      .expect(201)
    const proof = await attachProof(body.post.id, author)
    const originalProofId = await proof.reviewFile()
    const beforeEdit = await proof.getReview()
    expect(JSON.parse(beforeEdit.body.proofFacts)).toEqual([
      { ...submittedDetails, occurred_precision: 'day' },
      [],
      'credit_card',
    ])
    await proof.authorRequest
      .get(`${proof.path}/proof`)
      .expect(200)
      .expect(({ body: state }) => {
        expect(state).toMatchObject({ proofId: null, proofFacts: null })
      })

    await proof.authorRequest
      .patch(proof.path)
      .send({
        title: 'My application experience',
        markdown: 'Adding some narrative context to the application.',
        experience_template_key: 'credit_card',
        structured_data: { ...submittedDetails, vertical: 'credit_card', schema_version: 1 },
      })
      .expect(200)
    await proof.expectVerified(true)

    await proof.authorRequest
      .patch(proof.path)
      .send({
        experience_template_key: 'credit_card',
        structured_data: {
          ...submittedDetails,
          vertical: 'credit_card',
          schema_version: 1,
          credit_limit: { amount: 2_000_000, currency: 'usd' },
          application_date: '2026-03-16',
        },
      })
      .expect(200)
    await proof.expectVerified(false)
    const afterEdit = await proof.getReview()
    expect(afterEdit.body.proofId).not.toBe(originalProofId)
    expect(JSON.parse(afterEdit.body.proofFacts)[0]).toMatchObject({
      credit_limit: { amount: 2_000_000, currency: 'usd' },
      application_date: '2026-03-16',
    })
    await proof.verify(originalProofId).expect(409)
    expect(await proof.reviewFile()).not.toBe(originalProofId)
  })

  it('clears verification when a rating is added, changed or removed', async () => {
    const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
    const [first, second] = await Promise.all([
      createTestTopic({ user: author }),
      createTestTopic({ user: author }),
    ])
    const post = await createPost(author, WEB_PROVENANCE, {
      post_type: 'review',
      title: 'My experience with this product',
      markdown:
        'I spent several weeks using this product in different settings before writing this review. It was easy to set up and worked well during daily use. I compared how it performed with similar products and noted some differences in durability.',
      review_topic_ratings: [{ topic_id: first.id, rating: 3 }],
    })
    await approveTestPost(post.id)
    const proof = await attachProof(post.id, author)
    await proof.reviewFile()
    const original = await proof.getReview()
    expect(JSON.parse(original.body.proofFacts)[1]).toEqual([{ topic_id: first.id, rating: 3 }])
    const firstRatingPath = `${proof.path}/ratings/${first.id}`
    const secondRatingPath = `${proof.path}/ratings/${second.id}`

    await proof.authorRequest.patch(firstRatingPath).send({ rating: 3, order_index: 1 }).expect(204)
    await proof.expectVerified(true)
    await proof.authorRequest
      .post(`${proof.path}/ratings`)
      .send({
        topic_id: second.id,
        rating: 4,
        order_index: 2,
      })
      .expect(204)
    await proof.expectVerified(false)

    await proof.reviewFile()
    await proof.authorRequest.patch(secondRatingPath).send({ rating: 5 }).expect(204)
    await proof.expectVerified(false)

    await proof.reviewFile()
    await proof.authorRequest.delete(secondRatingPath).expect(204)
    await proof.expectVerified(false)

    const verifiedProofId = await proof.reviewFile()
    const ratingsPath = `${proof.path}/ratings`
    const firstRating = { topic_id: first.id, rating: 3, order_index: 1 }
    const reorderedRating = { ...firstRating, order_index: 0 }
    await proof.authorRequest
      .put(ratingsPath)
      .send({ expected_ratings: [firstRating], ratings: [reorderedRating] })
      .expect(204)
    await proof.expectVerified(true)

    await proof.authorRequest
      .put(ratingsPath)
      .send({ expected_ratings: [reorderedRating], ratings: [{ ...reorderedRating, rating: 5 }] })
      .expect(204)
    await proof.expectVerified(false)
    await proof.verify(verifiedProofId).expect(409)
  })
})
