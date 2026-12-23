import type {
  EmailTemplateInput,
  ProcessSendAccountSecurityEmailVariables,
} from '@queues/emails/types'
import { renderApiKeyIssuedEmail } from '@email-templates/core'
import { sendClassifiedEmail } from '@services/email-classification'
import { getDirectEmailAddress } from './recipient.mts'

export async function processSendAccountSecurityEmail(
  input: EmailTemplateInput,
  { apiKeyEvent }: ProcessSendAccountSecurityEmailVariables,
): Promise<unknown> {
  const content = apiKeyEvent
    ? await renderApiKeyIssuedEmail({ event: apiKeyEvent, uiLocale: input.uiLocale })
    : {
        subject: 'Your Vouchington sign-in settings changed',
        text: 'Your email address or sign-in methods changed. Your other sessions have been signed out. If you did not make this change, contact Vouchington support.',
      }
  return sendClassifiedEmail('processSendAccountSecurityEmail', {
    to: getDirectEmailAddress(input),
    ...content,
  })
}
