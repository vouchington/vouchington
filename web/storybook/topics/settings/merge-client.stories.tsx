import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { useState } from 'react'
import {
  clearTopicSearchFixture,
  setTopicSearchFixture,
} from '@/storybook/mocks/client-api-instance'
import {
  clearStoryMutationFixture,
  setStoryMutationFixture,
} from '@/storybook/mocks/story-mutation-fixture'
import { MergeClient } from '@/components/topics/settings/merge-client'
import { MergeExperienceTemplateChoice } from '@/components/topics/settings/merge-experience-template-choice'
import { StoryFrame } from '@/storybook/story-frame'
import { topics } from '@/storybook/entities/fixtures/topics'

const source = topics.find(topic => topic.name === 'Jane Analyst')!

const meta = {
  title: 'Topics/Merge',
  beforeEach() {
    setStoryMutationFixture()
    setTopicSearchFixture()
    return () => {
      clearStoryMutationFixture()
      clearTopicSearchFixture()
    }
  },
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

export const JaneAnalyst: Story = {
  render: () => (
    <StoryFrame>
      <MergeClient topic={source} />
    </StoryFrame>
  ),
}

function ExperienceTemplateChoicePreview() {
  const [value, setValue] = useState('')
  return (
    <MergeExperienceTemplateChoice
      source='employer'
      destination='university'
      value={value}
      onChange={setValue}
      disabled={false}
    />
  )
}

export const ChooseExperienceTemplate: Story = {
  render: () => (
    <StoryFrame>
      <ExperienceTemplateChoicePreview />
    </StoryFrame>
  ),
}
