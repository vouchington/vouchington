import { requireCurrentUser } from '@/lib/auth/require-current-user'
import { MyPageShell } from '@/components/my/my-page-shell'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'
import { ConnectSocialAside } from '@/components/asides/connect-social-aside'
import { UpgradeMembershipAside } from '@/components/asides/upgrade-membership-aside'
import { AboutVouchaAside } from '@/components/asides/about-voucha-aside'
import { SequentialAsideSuspense } from '@/components/asides/sequential-aside-suspense'
import { PageWithAside } from '@/components/page-with-aside'

export const dynamic = 'force-dynamic'
export const generateMetadata = translatedNoIndexMetadata(
  'extracted.communities.communityNav.settings_74a883a0',
)

export default async function MyLayout({ children }: { children: React.ReactNode }) {
  await requireCurrentUser()

  return (
    <PageWithAside
      showFooter={false}
      aside={
        <>
          <AboutVouchaAside />
          <SequentialAsideSuspense>
            <ConnectSocialAside />
            <UpgradeMembershipAside />
          </SequentialAsideSuspense>
        </>
      }
    >
      <MyPageShell>{children}</MyPageShell>
    </PageWithAside>
  )
}
