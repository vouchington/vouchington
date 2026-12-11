import { useState } from 'react'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import type { BuiltInExperienceTemplateKey } from '@ts-shared/experiences'
import { ExperienceComposer } from '@/components/posts/experience-composer'
import { ExperienceReportFormatSelect } from '@/components/posts/experience-report-format'
import { StoryFrame } from '@/storybook/story-frame'
import { bankAccountData, creditCardData, financialProfile } from './fixtures'

const meta = {
  title: 'Posts/Experience Fields',
  component: ExperienceComposer,
} satisfies Meta

export default meta
type Story = StoryObj

function ExperienceStory({
  initialVertical,
  data,
}: {
  initialVertical: BuiltInExperienceTemplateKey
  data: Record<string, unknown>
}) {
  const [vertical, setVertical] = useState<BuiltInExperienceTemplateKey | null>(initialVertical)
  const [structuredData, setStructuredData] = useState(data)
  const [saveToProfile, setSaveToProfile] = useState(true)
  return (
    <StoryFrame width='max-w-xl'>
      <ExperienceComposer
        templateKey={vertical}
        onTemplateChange={setVertical}
        data={structuredData}
        onChange={setStructuredData}
        profile={financialProfile}
        saveToProfile={saveToProfile}
        onSaveToProfileChange={setSaveToProfile}
        disabled={false}
        errors={{}}
        clearErrors={() => {}}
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

function ReportFormatStory() {
  const [format, setFormat] = useState<BuiltInExperienceTemplateKey | null>('credit_card')
  return (
    <StoryFrame width='max-w-xl'>
      <ExperienceReportFormatSelect
        templateKey={format}
        topicTemplateKey='credit_card'
        retainedTemplateKey='bank_account'
        disabled={false}
        changeReportFormat={setFormat}
      />
    </StoryFrame>
  )
}

export const ReportFormat: Story = {
  render: () => <ReportFormatStory />,
}
