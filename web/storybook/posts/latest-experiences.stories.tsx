import type { ComponentProps } from 'react'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { LatestExperiences } from '@/components/posts/latest-experiences'
import { useTranslations } from '@/lib/i18n/use-translations'
import { postsResponse } from '@/storybook/entities/fixtures/posts'
import { StoryFrame } from '@/storybook/story-frame'

type LatestExperiencesProps = ComponentProps<typeof LatestExperiences>

function LatestExperiencesStory(props: Omit<LatestExperiencesProps, 't'>) {
  return (
    <StoryFrame width='max-w-4xl'>
      <LatestExperiences
        {...props}
        t={useTranslations()}
      />
    </StoryFrame>
  )
}

const meta = {
  title: 'Posts/Latest Experiences',
  component: LatestExperiencesStory,
  args: {
    data: {
      ...postsResponse,
      results: postsResponse.results.filter(result => result.post_type === 'experience'),
    },
    template: 'credit_card',
    isAuthenticated: false,
  },
} satisfies Meta<typeof LatestExperiencesStory>

export default meta
type Story = StoryObj<typeof meta>

export const Default: Story = {}

export const Empty: Story = {
  args: { data: { ...postsResponse, results: [] } },
}
