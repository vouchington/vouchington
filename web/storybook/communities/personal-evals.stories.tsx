import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { PersonalEvals } from '@/components/communities/personal-evals'
import '@/storybook/mocks/client-api-instance'
import { StoryFrame } from '@/storybook/story-frame'

const meta = {
  title: 'Communities/Personal evals',
  component: PersonalEvals,
  render: args => (
    <StoryFrame>
      <PersonalEvals {...args} />
    </StoryFrame>
  ),
} satisfies Meta<typeof PersonalEvals>
export default meta
export const Closed: StoryObj<typeof meta> = { args: { slug: 'gardening' } }
