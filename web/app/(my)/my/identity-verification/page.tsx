export const dynamic = 'force-dynamic'

import { SettingsPageHeader } from '@/components/my/settings-page-header'
import { getMyIdentityVerification } from '@/lib/api/server/my'
import { getResolvedUiLocale } from '@/lib/i18n/get-resolved-ui-locale'
import { getTranslations } from '@/lib/i18n/get-translations'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { IdentityVerificationContent } from './identity-verification-content'
import { formatVerificationFee } from './verification-fee'

import { confirmCheckout, type CheckoutPageProps } from '@/lib/api/server/checkout'
import { CheckoutReturn } from '../checkout-return'

export const generateMetadata = translatedNoIndexMetadata(
  'extracted.identityVerification.page.identityVerification_11c4c9be',
)

export default async function IdentityVerificationPage({ searchParams }: CheckoutPageProps) {
  const confirmation = await confirmCheckout('identity', searchParams)
  const [t, data, uiLocale] = await Promise.all([
    getTranslations(),
    getMyIdentityVerification(),
    getResolvedUiLocale(),
  ])

  return (
    <div className='space-y-6'>
      {confirmation && !confirmation.failed && <CheckoutReturn />}
      <SettingsPageHeader
        title={t('extracted.identityVerification.page.identityVerification_11c4c9be')}
        description={t(
          'extracted.identityVerification.page.verifyYourIdentityWithAGovernment_0b76ee2c',
        )}
      />
      <IdentityVerificationContent
        verificationStatus={data.verification_status}
        verifiedBadgeVisible={data.is_verified_badge_visible}
        publicVerifiedNameDisplay={data.public_verified_name_display}
        verificationFee={formatVerificationFee(uiLocale)}
      />
    </div>
  )
}
