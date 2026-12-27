import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createRequest } from '@voucha/test-helpers/api/server'
import { createTestUser } from '@voucha/test-helpers'
import {
  createEmailUnsubscribeUrl,
  getEmailPreferences,
  type EmailPreferences,
  type EmailUnsubscribeCategory,
} from '@services/users'
import type { PrivateUser } from '@services/users/types'

const ENCRYPTION_KEYS = 'test:raw32:this fake test key is not secret'

function emailUnsubscribeToken(userId: string, category: EmailUnsubscribeCategory): string {
  const token = new URL(createEmailUnsubscribeUrl(userId, category)).searchParams.get('token')
  if (token === null) throw new Error('Unsubscribe URL did not include a token')
  return token
}

describe('GET /api/v1/my/email-preferences', () => {
  let user: PrivateUser

  beforeEach(async () => {
    vi.stubEnv('VOUCHA_STORED_SECRET_ENCRYPTION_KEYS', ENCRYPTION_KEYS)
    user = await createTestUser()
  })

  // Restore the setup key so later files in the worker keep decrypting rows written under it.
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('returns email preferences for the current user', async () => {
    const request = createRequest()
    await request.authenticateAs(user)

    const response = await request.get('/api/v1/my/email-preferences').expect(200)
    expect(response.body.email_preferences).toMatchObject({
      is_engagement_emails_enabled: true,
      news_digest_frequency: 'weekly',
      is_moderation_emails_enabled: true,
      community_digest_frequency: 'weekly',
    } satisfies Partial<EmailPreferences>)
  })
})

describe('PATCH /api/v1/my/email-preferences', () => {
  let user: PrivateUser

  beforeEach(async () => {
    vi.stubEnv('VOUCHA_STORED_SECRET_ENCRYPTION_KEYS', ENCRYPTION_KEYS)
    user = await createTestUser()
  })

  // Restore the setup key so later files in the worker keep decrypting rows written under it.
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it('updates first-party email preferences', async () => {
    const request = createRequest()
    await request.authenticateAs(user)

    const response = await request
      .patch('/api/v1/my/email-preferences')
      .send({
        is_engagement_emails_enabled: false,
        news_digest_frequency: 'daily',
        is_moderation_emails_enabled: false,
        community_digest_frequency: 'none',
        moderation_email_cadence: 'selected_days',
        moderation_email_days_of_week: [1, 3, 5],
        moderation_email_time_of_day: '10:30',
        moderation_email_timezone: 'UTC',
      })
      .expect(200)

    expect(response.body.email_preferences).toMatchObject({
      is_engagement_emails_enabled: false,
      news_digest_frequency: 'daily',
      is_moderation_emails_enabled: false,
      community_digest_frequency: 'none',
      moderation_email_cadence: 'selected_days',
      moderation_email_days_of_week: [1, 3, 5],
      moderation_email_time_of_day: '10:30',
      moderation_email_timezone: 'UTC',
    } satisfies Partial<EmailPreferences>)
  })

  it('rejects invalid frequencies', async () => {
    const request = createRequest()
    await request.authenticateAs(user)

    await request
      .patch('/api/v1/my/email-preferences')
      .send({ news_digest_frequency: 'hourly' })
      .expect(422)
  })
})

describe('POST /api/v1/email-unsubscribe', () => {
  beforeEach(() => {
    vi.stubEnv('VOUCHA_STORED_SECRET_ENCRYPTION_KEYS', ENCRYPTION_KEYS)
  })

  // Restore the setup key so later files in the worker keep decrypting rows written under it.
  afterEach(() => {
    vi.unstubAllEnvs()
  })

  it.each(['outcome_emails', 'news_digest', 'community_digest'] as const)(
    'redirects and previews only the %s category without changing preferences',
    async category => {
      const user = await createTestUser()
      const before = await getEmailPreferences(user.id)
      const token = emailUnsubscribeToken(user.id, category)
      const query = `?token=${encodeURIComponent(token)}`
      await createRequest()
        .get(`/api/v1/email-unsubscribe${query}`)
        .expect(302)
        .expect('Location', `/email/unsubscribe${query}`)
      await createRequest()
        .post('/api/v1/email-unsubscribe/preview')
        .send({ token })
        .expect(200, { category })
      await expect(getEmailPreferences(user.id)).resolves.toEqual(before)
    },
  )

  it('rejects invalid previews', async () => {
    await createRequest()
      .post('/api/v1/email-unsubscribe/preview')
      .send({ token: 'invalid' })
      .expect(400)
  })

  it('accepts a signed one-click form without login', async () => {
    const user = await createTestUser()
    const token = emailUnsubscribeToken(user.id, 'outcome_emails')
    const request = createRequest()

    await request
      .post(`/api/v1/email-unsubscribe?token=${encodeURIComponent(token)}`)
      .set('Content-Type', 'application/x-www-form-urlencoded')
      .send('List-Unsubscribe=One-Click')
      .expect(200, { ok: true })

    await expect(getEmailPreferences(user.id)).resolves.toMatchObject({
      is_engagement_emails_enabled: false,
    } satisfies Partial<EmailPreferences>)
  })

  it.each([
    ['news_digest' as const, { news_digest_frequency: 'none' }],
    [
      'community_digest' as const,
      { is_moderation_emails_enabled: false, community_digest_frequency: 'none' },
    ],
  ])('unsubscribes from the %s category', async (category, expected) => {
    const user = await createTestUser()
    const token = emailUnsubscribeToken(user.id, category)

    await createRequest()
      .post(`/api/v1/email-unsubscribe?token=${encodeURIComponent(token)}`)
      .expect(200)

    await expect(getEmailPreferences(user.id)).resolves.toMatchObject(expected)
  })

  it('rejects an invalid unsubscribe token without login', async () => {
    await createRequest().post('/api/v1/email-unsubscribe?token=invalid').expect(400)
  })

  it('accepts an unsubscribe token in the request body', async () => {
    const user = await createTestUser()
    const token = emailUnsubscribeToken(user.id, 'outcome_emails')

    await createRequest().post('/api/v1/email-unsubscribe').send({ token }).expect(200)

    await expect(getEmailPreferences(user.id)).resolves.toMatchObject({
      is_engagement_emails_enabled: false,
    } satisfies Partial<EmailPreferences>)
  })
})
