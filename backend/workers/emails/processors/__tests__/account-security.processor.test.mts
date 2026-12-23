import { beforeEach, describe, expect, it, vi } from 'vitest'
import * as ses from '@modules/aws/ses'
import { processSendAccountSecurityEmail } from '../account-security.mts'

describe('processSendAccountSecurityEmail', () => {
  beforeEach(() => {
    vi.restoreAllMocks()
    vi.spyOn(ses, 'sendEmail').mockResolvedValue({} as never)
  })

  it.each([
    ['created', 'A new API key was created on your account'],
    ['rotated', 'An API key was rotated on your account'],
  ] as const)('reports a %s API key in the member locale', async (apiKeyEvent, subject) => {
    await processSendAccountSecurityEmail(
      { emailAddress: 'tests+api-key@voucha.ai', uiLocale: 'en' },
      { apiKeyEvent },
    )

    expect(ses.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: 'tests+api-key@voucha.ai',
        subject,
        text: expect.stringContaining('Signing out your devices does not revoke API keys.'),
      }),
    )
  })

  it('keeps the sign-in settings notice when no API key is involved', async () => {
    await processSendAccountSecurityEmail({ emailAddress: 'tests+security@voucha.ai' }, {})

    expect(ses.sendEmail).toHaveBeenCalledWith(
      expect.objectContaining({ subject: 'Your Vouchington sign-in settings changed' }),
    )
  })
})
