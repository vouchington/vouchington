import { defineEmail } from './define-email.tsx'
import {
  type EmailRenderResultPromise,
  type PreviewableEmailComponent,
  resolveEmailLocale,
  Body,
  Container,
  Head,
  Html,
  Preview,
  Section,
  Text,
  renderEmail as renderTemplateEmail,
} from '@vouchington/email'

import { SUPPORTED_UI_LOCALES, DEFAULT_UI_LOCALE } from '@ts-shared/languages/ui-locales'

import { emailCopy } from './catalog-copy.mts'
import { VouchaFooter, VouchaHeader } from './components.tsx'
import { getLocalizedSignoff } from './locale.mts'
import { styles } from './styles.mts'
import type { ApiKeyIssuedEmailProps } from './types.mts'

function getCopy({ event, uiLocale }: ApiKeyIssuedEmailProps) {
  const locale = resolveEmailLocale(uiLocale, SUPPORTED_UI_LOCALES, DEFAULT_UI_LOCALE)
  const t = emailCopy(locale, 'api-key-issued')
  return {
    locale,
    heading: event === 'rotated' ? t('headingRotated') : t('headingCreated'),
    body: event === 'rotated' ? t('bodyRotated') : t('bodyCreated'),
    secure: t('secure'),
  }
}

const ApiKeyIssuedEmail: PreviewableEmailComponent<ApiKeyIssuedEmailProps> = props =>
  (() => {
    const { locale, heading, body, secure } = getCopy(props)

    return (
      <Html lang={locale}>
        <Head />
        <Preview>{heading}</Preview>
        <Body
          lang={locale}
          style={styles.main}
        >
          <Container style={styles.container}>
            <VouchaHeader />
            <Section style={styles.section}>
              <Text style={styles.heading}>{heading}</Text>
              <Text style={styles.paragraph}>{body}</Text>
              <Text style={styles.paragraph}>{secure}</Text>
            </Section>

            <VouchaFooter uiLocale={locale} />
          </Container>
        </Body>
      </Html>
    )
  })()

async function renderApiKeyIssuedEmail(props: ApiKeyIssuedEmailProps): EmailRenderResultPromise {
  const { locale, heading, body, secure } = getCopy(props)
  return renderTemplateEmail({
    subject: heading,
    element: <ApiKeyIssuedEmail {...props} />,
    pretty: true,
    text: `${body}\n\n${secure}\n\n${getLocalizedSignoff(locale)}`,
  })
}

const RenderableApiKeyIssuedEmail = defineEmail(ApiKeyIssuedEmail, renderApiKeyIssuedEmail, {
  event: 'created',
})
export default RenderableApiKeyIssuedEmail
