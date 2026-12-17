import { defineEmail } from './define-email.tsx'
import {
  emailOptional,
  type EmailRenderResultPromise,
  type PreviewableEmailComponent,
  renderEmail as renderTemplateEmail,
} from '@vouchington/email'

import { getLocalizedSignoff } from './locale.mts'
import {
  RecommendationEmailLayout,
  type RecommendationEmailLayoutProps,
} from './recommendation-email-layout.tsx'

function recommendationEmailText({
  locale,
  t,
  userName,
  recommendations,
  settingsUrl,
  unsubscribeUrl,
  physicalAddress,
}: RecommendationEmailLayoutProps): string {
  return [
    emailOptional(t, 'greeting', userName),
    '',
    t('bodyText'),
    '',
    ...recommendations.flatMap(recommendation => [
      recommendation.name,
      recommendation.detail,
      `${t('itemButton')}: ${recommendation.url}`,
      '',
    ]),
    `${t('manage')}: ${settingsUrl}`,
    '',
    `${t('unsubscribe')}: ${unsubscribeUrl}`,
    '',
    getLocalizedSignoff(locale),
    '',
    physicalAddress,
  ].join('\n')
}

// The sent HTML renders the same component the React Email preview server shows.
export function createRecommendationEmail<TProps extends object>(
  toLayoutProps: (props: TProps) => RecommendationEmailLayoutProps,
  previewProps: NoInfer<TProps>,
): PreviewableEmailComponent<TProps> & { render: (props: TProps) => EmailRenderResultPromise } {
  const Email: PreviewableEmailComponent<TProps> = props => (
    <RecommendationEmailLayout {...toLayoutProps(props)} />
  )
  async function renderEmail(props: TProps): EmailRenderResultPromise {
    const layoutProps = toLayoutProps(props)
    return renderTemplateEmail({
      subject: layoutProps.t('subject'),
      element: <Email {...props} />,
      pretty: true,
      text: recommendationEmailText(layoutProps),
    })
  }
  return defineEmail(Email, renderEmail, previewProps)
}
