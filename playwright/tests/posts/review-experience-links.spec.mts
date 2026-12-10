import { createPost } from '../../../backend/services/posts/create.mts'
import {
  approveTestPost,
  CONTRIBUTING_USER_AGE_MS,
  createTestTopic,
  createTestUserWithAge,
  WEB_PROVENANCE,
} from '../../../backend/test-helpers/index.mts'
import { loginAsUser } from '../../helpers/auth.mts'
import { navigateTo } from '../../helpers/hydration.mts'
import { expect, test } from '../../helpers/test.mts'

test('a review author links an experience and follows the link from the review', async ({
  page,
}) => {
  const author = await createTestUserWithAge(CONTRIBUTING_USER_AGE_MS)
  const topic = await createTestTopic({ user: author })
  const [experience, review] = await Promise.all([
    createPost(author, WEB_PROVENANCE, {
      post_type: 'experience',
      title: 'My application arrived by mail',
      markdown: 'The application arrived a week after I requested it.',
      experience_template_key: null,
      structured_data: {
        topic_ids: [topic.id],
        outcome_text: 'Application arrived',
        application_date: '2026-11-01',
      },
    }),
    createPost(author, WEB_PROVENANCE, {
      post_type: 'review',
      title: 'How the application process worked for me',
      markdown:
        'The instructions made the process easy to follow. The application listed the required documents in advance, and the staff confirmed my submission by email. The wait took longer than expected, but I could check the decision online before the letter arrived.',
      review_topic_ratings: [{ topic_id: topic.id, rating: 4 }],
    }),
  ])
  const followUp = await createPost(author, WEB_PROVENANCE, {
    post_type: 'experience',
    follow_up_to_post_id: experience.id,
    title: 'I received a decision',
    markdown: 'The decision arrived after I sent the application.',
    experience_template_key: null,
    structured_data: {
      topic_ids: [topic.id],
      outcome_text: 'Decision arrived',
      application_date: '2026-11-15',
    },
  })
  await Promise.all([experience.id, review.id, followUp.id].map(id => approveTestPost(id)))
  await loginAsUser(page, author.id)
  await navigateTo(page, `/review/${review.id}/edit`)

  await page.getByRole('button', { name: 'Choose experiences' }).click()
  await page.getByRole('checkbox', { name: experience.title }).check()
  await page.getByRole('button', { name: 'Advanced' }).click()
  const anonymity = page.getByRole('checkbox', { name: 'Post anonymously' })
  await anonymity.check()
  await anonymity.uncheck()
  await expect(page.getByRole('checkbox', { name: experience.title })).toBeChecked()
  await page.getByTestId('post-form-submit').click()
  const experienceLink = page.getByRole('link', { name: experience.title })
  await expect(experienceLink).toBeVisible()
  await expect(page.getByRole('link', { name: followUp.title })).toBeVisible()
  await experienceLink.click()
  await expect(page.getByRole('heading', { name: experience.title })).toBeVisible()

  await page.goBack()
  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Advanced' }).click()
  await anonymity.check()
  await page.getByTestId('post-form-submit').click()
  await expect(page.getByRole('heading', { name: review.title })).toBeVisible()
  await expect(experienceLink).toHaveCount(0)

  await page.getByRole('button', { name: 'More actions' }).click()
  await page.getByRole('menuitem', { name: 'Edit', exact: true }).click()
  await page.getByRole('button', { name: 'Advanced' }).click()
  await anonymity.uncheck()
  await page.getByRole('button', { name: 'Choose experiences' }).click()
  const restoredSelection = page.getByRole('checkbox', { name: experience.title })
  await expect(restoredSelection).toBeChecked()
  await restoredSelection.uncheck()
  await page.getByTestId('post-form-submit').click()
  await expect(page.getByRole('heading', { name: review.title })).toBeVisible()
  await expect(experienceLink).toHaveCount(0)
})
