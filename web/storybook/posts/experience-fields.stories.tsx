import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ExperienceFields, type ExperienceTemplateKey } from '@/components/posts/experience-fields'
import { StoryFrame } from '@/storybook/story-frame'
import { bankAccountData, creditCardData, financialProfile } from './fixtures'

const meta = {
  title: 'Posts/Experience Fields',
  component: ExperienceFields,
} satisfies Meta

export default meta
type Story = StoryObj

function ExperienceStory({
  initialVertical,
  data,
}: {
  initialVertical: ExperienceTemplateKey
  data: Record<string, unknown>
}) {
  const [vertical, setVertical] = useState(initialVertical)
  const [structuredData, setStructuredData] = useState(data)
  const [saveToProfile, setSaveToProfile] = useState(true)
  return (
    <StoryFrame width='max-w-xl'>
      <ExperienceFields
        vertical={vertical}
        onVerticalChange={setVertical}
        structuredData={structuredData}
        onStructuredDataChange={setStructuredData}
        userFinancialProfile={financialProfile}
        saveToProfile={saveToProfile}
        onSaveToProfileChange={setSaveToProfile}
      />
    </StoryFrame>
  )
}

export const CreditCard: Story = {
  render: () => (
    <ExperienceStory
      initialVertical='credit_card'
      data={creditCardData}
    />
  ),
}

export const BankAccount: Story = {
  render: () => (
    <ExperienceStory
      initialVertical='bank_account'
      data={bankAccountData}
    />
  ),
}
