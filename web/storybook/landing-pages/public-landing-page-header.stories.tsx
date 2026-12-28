import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { PublicLandingPageHeader } from '@/components/landing-pages/public-landing-page-header'
import { publicLandingPage } from '@/storybook/entities/fixtures/landing'
import { landingPageNamedHref } from '@/lib/links/entity-href'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Landing Pages/Public Landing Page Header',
  component: PublicLandingPageHeader,
} satisfies Meta<typeof PublicLandingPageHeader>

export default meta
type Story = StoryObj<typeof meta>

const page = publicLandingPage.landing_page
const user = publicLandingPage.user

export const RewardsSetup: Story = {
  args: {
    canonicalHref: landingPageNamedHref(user.username, page.slug),
    displayName: user.display_name,
    profileImagePath: null,
    subtitle: page.subtitle,
    title: page.title,
    userBioHtml: publicLandingPage.user_bio_html,
    detectedLanguage: user.lingua_rs_detected_language,
    username: user.username,
  },
  render: args => (
    <StoryFrame>
      <PublicLandingPageHeader {...args} />
    </StoryFrame>
  ),
}
