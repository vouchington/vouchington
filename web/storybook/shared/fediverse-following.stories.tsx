import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { FediverseFollowing } from '@/components/my/fediverse-following'
import { FeatureFlagsProvider } from '@/lib/feature-flags/context'
import { RuntimePublicConfigProvider } from '@/lib/runtime-public-config-provider'

const meta = {
  title: 'Shared/FediverseFollowing',
  component: FediverseFollowing,
  decorators: [
    Story => (
      <main className='min-h-screen bg-background p-6 text-foreground'>
        <FeatureFlagsProvider globalFlags={{ fediverse: true }}>
          <RuntimePublicConfigProvider config={{ siteHostname: 'voucha.ai' }}>
            <div className='mx-auto max-w-2xl'>
              <Story />
            </div>
          </RuntimePublicConfigProvider>
        </FeatureFlagsProvider>
      </main>
    ),
  ],
} satisfies Meta<typeof FediverseFollowing>

export default meta
type Story = StoryObj<typeof meta>

export const Off: Story = {
  args: { user: { id: 'user-1', username: 'alice', is_fediverse_federation_enabled: false } },
}

export const On: Story = {
  args: { user: { id: 'user-1', username: 'alice', is_fediverse_federation_enabled: true } },
}

export const NeedsUsername: Story = {
  args: { user: { id: 'user-1', username: null, is_fediverse_federation_enabled: false } },
}
