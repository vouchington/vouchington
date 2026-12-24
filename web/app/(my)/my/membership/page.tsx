export const dynamic = 'force-dynamic'

import Link from 'next/link'
import { redirect } from 'next/navigation'
import { ApiError } from '@vouchington/api-client'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { getMembership } from '@/lib/api/server'
import { requestLoginHref } from '@/lib/auth/request-login-href'
import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { MembershipStatus } from '@/components/memberships/membership-status'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { SettingsPageHeader } from '@/components/my/settings-page-header'
import { getTranslations } from '@/lib/i18n/get-translations'
import { isEntitledMembership } from './is-entitled-membership'
import { confirmCheckout, type CheckoutPageProps } from '@/lib/api/server/checkout'
import { CheckoutReturn } from '../checkout-return'

export const generateMetadata = translatedNoIndexMetadata(
  'extracted.membership.page.membership_9feceb93',
)

export default async function MembershipPage({ searchParams }: CheckoutPageProps) {
  await requireCurrentUser()
  const confirmation = await confirmCheckout('membership', searchParams)
  const [t, membershipData] = await Promise.all([
    getTranslations(),
    confirmation?.overview ??
      getMembership().catch(async (err: unknown) => {
        if (err instanceof ApiError && err.status === 401) redirect(await requestLoginHref())
        throw err
      }),
  ])

  const { membership, management } = membershipData
  const isActivatingAfterCheckout = confirmation?.pending && !isEntitledMembership(membership)

  return (
    <div className='space-y-6'>
      {confirmation && !confirmation.failed && <CheckoutReturn />}
      <SettingsPageHeader
        title={t('extracted.membership.page.membership_9feceb93')}
        description={t('extracted.membership.page.manageYourMembershipPlanAndBilling_2b3c4d5e')}
      />
      {isActivatingAfterCheckout ? (
        <Card className='p-4'>
          <output>
            {t(
              'extracted.identityVerification.identityVerificationContent.paymentInProgress_3e4889ac',
            )}
          </output>
        </Card>
      ) : membership ? (
        <MembershipStatus
          membership={membership}
          management={management}
        />
      ) : (
        <Card className='p-4'>
          <p className='mb-4 text-muted-foreground'>
            {t('extracted.membership.page.youDonTHaveAnActive_06226256')}
          </p>
          <Button
            data-pw='membership-view-plans'
            asChild
          >
            <Link
              href='/plans'
              prefetch={false}
            >
              {t('extracted.membership.page.viewPlans_a865d424')}
            </Link>
          </Button>
        </Card>
      )}
    </div>
  )
}
