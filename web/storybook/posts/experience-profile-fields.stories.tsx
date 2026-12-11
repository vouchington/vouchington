import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { ExperienceProfileFields } from '@/components/posts/experience-profile-fields'
import type { ExperienceTemplateKey } from '@/components/posts/experience-fields'
import { StoryFrame } from '@/storybook/story-frame'
import { bankAccountData, creditCardData, financialProfile } from './fixtures'

const meta = {
  title: 'Posts/Experience Profile Fields',
  component: ExperienceProfileFields,
} satisfies Meta

export default meta
type Story = StoryObj

function ProfileFieldsStory({
  vertical,
  data,
}: {
  vertical: ExperienceTemplateKey
  data: Record<string, unknown>
}) {
  const [current, setCurrent] = useState(data)
  const [saveToProfile, setSaveToProfile] = useState(vertical === 'credit_card')
  return (
    <StoryFrame width='max-w-xl'>
      <ExperienceProfileFields
        vertical={vertical}
        data={current}
        onUpdate={(key, value) => setCurrent(previous => ({ ...previous, [key]: value }))}
        userFinancialProfile={financialProfile}
        saveToProfile={saveToProfile}
        onSaveToProfileChange={setSaveToProfile}
      />
    </StoryFrame>
  )
}

export const CreditCard: Story = {
  render: () => (
    <ProfileFieldsStory
      vertical='credit_card'
      data={creditCardData}
    />
  ),
}

export const BankAccount: Story = {
  render: () => (
    <ProfileFieldsStory
      vertical='bank_account'
      data={bankAccountData}
    />
  ),
}
