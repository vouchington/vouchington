import type { Context } from '@jongleberry/api-server'
import app from '../../app.mts'
import { requireAuth, parseJsonBody, validateRequestContract } from '../../response-helpers.mts'
import {
  assertNotSuspended,
  getEmailPreferences,
  updateEmailPreferences,
  type EmailPreferences,
} from '@services/users'

type UpdateEmailPreferencesRequest = Partial<EmailPreferences> & {
  expected_moderation_email_days_of_week?: number[]
}

// GET /api/v1/my/email-preferences
app.route('/api/v1/my/email-preferences').get(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'GET:/api/v1/my/email-preferences')
  const email_preferences = await getEmailPreferences(currentUser.id)
  ctx.json({ email_preferences })
})

// PATCH /api/v1/my/email-preferences
app.route('/api/v1/my/email-preferences').patch(async (ctx: Context) => {
  const currentUser = await requireAuth(ctx, 'PATCH:/api/v1/my/email-preferences')
  assertNotSuspended(currentUser)
  const body = await parseJsonBody<UpdateEmailPreferencesRequest>(ctx)
  validateRequestContract(ctx, 'PATCH:/api/v1/my/email-preferences', { body })
  const { expected_moderation_email_days_of_week: expectedDays, ...changes } = body
  ctx.assert(
    !expectedDays || changes.moderation_email_days_of_week,
    422,
    'Expected days require a weekday selection',
  )
  const email_preferences = await updateEmailPreferences(currentUser.id, changes, expectedDays)
  ctx.json({ email_preferences })
})
