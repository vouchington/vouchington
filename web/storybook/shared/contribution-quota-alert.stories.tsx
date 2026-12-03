import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ContributionQuotaAlert } from '@/components/shared/contribution-quota-alert'
import type { ContributionQuotaError } from '@/lib/api/contribution-limit-message'

const meta = {
  title: 'Shared/ContributionQuotaAlert',
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const upgradeEligibleQuotaError: ContributionQuotaError = {
  message: 'You have reached the hourly limit for adding sources. Try again in about 1 hour.',
  canUpgrade: true,
}

const nonUpgradeQuotaError: ContributionQuotaError = {
  message: 'You have reached the daily contribution limit. Try again tomorrow.',
  canUpgrade: false,
}

export const WithUpgrade: Story = {
  render: () => (
    <main className='bg-background p-6 text-foreground'>
      <div className='max-w-lg'>
        <ContributionQuotaAlert quotaError={upgradeEligibleQuotaError} />
      </div>
    </main>
  ),
}

export const WithoutUpgrade: Story = {
  render: () => (
    <main className='bg-background p-6 text-foreground'>
      <div className='max-w-lg'>
        <ContributionQuotaAlert quotaError={nonUpgradeQuotaError} />
      </div>
    </main>
  ),
}
