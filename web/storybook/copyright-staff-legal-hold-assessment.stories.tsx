import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, within } from 'storybook/test'
import { LegalHoldAssessmentFields } from '@/components/copyright/copyright-staff-legal-hold-assessment'
import { makeBusyUsStaffCase } from '@/test-helpers/api-responses/copyright-staff-case'

const notice = makeBusyUsStaffCase()
const ignoreChange = () => undefined

const meta = {
  title: 'Copyright/Staff Legal Hold Assessment',
  component: LegalHoldAssessmentFields,
  args: {
    ccbClaimKind: 'claim',
    commencedAt: '2026-07-01T12:00',
    fromOriginalClaimant: true,
    hold: notice.legal_holds[0]!,
    pending: false,
    proceedingKind: 'ccb',
    rationale: 'Reviewed the court filing.',
    receivedAt: '2026-07-01T12:30',
    sameMaterial: true,
    selectedTargetIds: notice.targets.map(target => target.id),
    setCcbClaimKind: ignoreChange,
    setCommencedAt: ignoreChange,
    setFromOriginalClaimant: ignoreChange,
    setProceedingKind: ignoreChange,
    setReceivedAt: ignoreChange,
    setSameMaterial: ignoreChange,
    setSelectedTargetIds: ignoreChange,
    submit: ignoreChange,
    targets: notice.targets,
  },
} satisfies Meta<typeof LegalHoldAssessmentFields>

export default meta
type Story = StoryObj<typeof meta>

export const Ready: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('button', { name: 'Record assessment' })).toBeEnabled()
  },
}

export const Saving: Story = {
  args: { pending: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(canvas.getByRole('combobox', { name: 'Proceeding' })).toBeDisabled()
    await expect(canvas.getByLabelText('Proceeding commenced')).toBeDisabled()
    await expect(canvas.getByRole('checkbox', { name: /Target 1/ })).toBeDisabled()
    await expect(canvas.getByRole('button', { name: 'Record assessment' })).toBeDisabled()
  },
}
