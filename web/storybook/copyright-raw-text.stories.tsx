import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect } from 'storybook/test'
import { CopyrightEmailRecommendation } from '@/components/copyright/copyright-email-recommendation'
import { CopyrightStaffCounterNotices } from '@/components/copyright/copyright-staff-case-detail'
import { CopyrightStaffLegalHoldReview } from '@/components/copyright/copyright-staff-case-legal-hold'
import { makeBusyUsStaffCase } from '@/test-helpers/api-responses/copyright-staff-case'
import { StoryFrame } from './story-frame'

const meta = {
  title: 'Copyright/Raw text',
  decorators: [
    Story => (
      <StoryFrame width='max-w-80'>
        <Story />
      </StoryFrame>
    ),
  ],
} satisfies Meta

export default meta
type Story = StoryObj<typeof meta>

const longText = 'a'.repeat(300)
const notice = makeBusyUsStaffCase()
const review = { pending: false, rationale: 'Reviewed', submit: () => undefined }

/** Raw text wraps. A box that scrolls sideways cannot be scrolled with the keyboard. */
async function expectWrappedText(canvasElement: HTMLElement) {
  const box = canvasElement.querySelector('pre')
  if (!box) throw new Error('No raw text on the page')
  await expect(box).toHaveTextContent(longText)
  await expect(box.scrollWidth).toBeLessThanOrEqual(box.clientWidth)
}

export const CounterNotice: Story = {
  render: () => (
    <CopyrightStaffCounterNotices
      {...review}
      canSubmit
      notice={{
        ...notice,
        counter_notices: [{ ...notice.counter_notices[0]!, statement: { name: longText } }],
      }}
    />
  ),
  play: ({ canvasElement }) => expectWrappedText(canvasElement),
}

export const CourtFiling: Story = {
  render: () => (
    <CopyrightStaffLegalHoldReview
      {...review}
      targets={notice.targets}
      hold={{ ...notice.legal_holds[0]!, statement: { description: longText } }}
    />
  ),
  play: ({ canvasElement }) => expectWrappedText(canvasElement),
}

export const AgentRecommendation: Story = {
  render: () => (
    <CopyrightEmailRecommendation
      recommendation={{ id: 'recommendation-1', structured_output: { summary: longText } }}
    />
  ),
  play: ({ canvasElement }) => expectWrappedText(canvasElement),
}
