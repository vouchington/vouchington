import { AboutVouchaAside } from '@/components/asides/about-voucha-aside'
import { TrendingTopicsAside } from '@/components/asides/trending-topics-aside'
import { ContributeCtaAside } from '@/components/asides/contribute-cta-aside'
import { UpgradeMembershipAside } from '@/components/asides/upgrade-membership-aside'
import { SequentialAsideSuspense } from '@/components/asides/sequential-aside-suspense'

/** `showContributionWaits` is for the create pages; it asks the server for each action's wait. */
export function PostsDiscoveryAside({
  showContributionWaits = false,
}: {
  showContributionWaits?: boolean
}) {
  return (
    <>
      <AboutVouchaAside />
      <SequentialAsideSuspense>
        <TrendingTopicsAside />
        <ContributeCtaAside showWaits={showContributionWaits} />
        <UpgradeMembershipAside />
      </SequentialAsideSuspense>
    </>
  )
}
