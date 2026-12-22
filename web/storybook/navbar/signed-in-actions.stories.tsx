import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { InboxButton } from '@/components/notifications/inbox-button'
import { ProfileMenu } from '@/components/navbar/profile-menu'
import { SignedInActions } from '@/components/navbar/signed-in-actions'
import { NavbarWriteButton } from '@/components/navbar/topbar-actions'
import { toProfileMenuUser } from '@/lib/auth/client-auth-user'
import { clearNavbarFixture, setNavbarFixture } from '@/storybook/mocks/navbar-fixture'
import { StoryFrame } from '@/storybook/story-frame'
import { storyCurrentUser } from '@/storybook/entities/fixtures/users'

const meta = {
  title: 'Navbar/Signed In Actions',
  beforeEach() {
    setNavbarFixture()
    return () => clearNavbarFixture()
  },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {
  render: () => (
    <StoryFrame width='max-w-sm'>
      <div className='flex items-center justify-end gap-2'>
        <SignedInActions
          inbox={<InboxButton userId={storyCurrentUser.id} />}
          profile={
            <ProfileMenu
              user={toProfileMenuUser(storyCurrentUser)}
              onLogout={() => {}}
            />
          }
        >
          <NavbarWriteButton onOpenWrite={() => {}} />
        </SignedInActions>
      </div>
    </StoryFrame>
  ),
}
