import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import { expect, within } from 'storybook/test'
import { CopyrightEmailSesVerdicts } from '@/components/copyright/copyright-email-ses-verdicts'

const meta = {
  title: 'Copyright/Email SES Verdicts',
  component: CopyrightEmailSesVerdicts,
  args: {
    verdicts: { spf: 'pass', dkim: 'pass', dmarc: 'pass', spam: 'pass', virus: 'pass' },
  },
} satisfies Meta<typeof CopyrightEmailSesVerdicts>

export default meta
type Story = StoryObj<typeof meta>

// Badges render in the fixed order SPF, DKIM, DMARC, Spam, Malware.
function badgeLabels(canvasElement: HTMLElement) {
  const region = within(canvasElement).getByRole('region', {
    name: 'Email authentication and scan results',
  })
  return within(region)
    .getAllByRole('definition')
    .map(badge => badge.textContent)
}

function riskNote(canvasElement: HTMLElement) {
  return within(canvasElement).queryByRole('note', { name: 'Authentication risk' })
}

export const AllPass: Story = {
  play: async ({ canvasElement }) => {
    await expect(badgeLabels(canvasElement)).toEqual(['Pass', 'Pass', 'Pass', 'Pass', 'Pass'])
    await expect(riskNote(canvasElement)).toBeNull()
  },
}

export const AuthenticationFailures: Story = {
  args: {
    verdicts: { spf: 'fail', dkim: 'fail', dmarc: 'fail', spam: 'fail', virus: 'pass' },
  },
  play: async ({ canvasElement }) => {
    await expect(badgeLabels(canvasElement)).toEqual(['Fail', 'Fail', 'Fail', 'Fail', 'Pass'])
    const note = within(canvasElement).getByRole('note', { name: 'Authentication risk' })
    await expect(note).toBeVisible()
    const items = within(note).getAllByRole('listitem')
    await expect(items.map(item => item.textContent?.split(':')[0])).toEqual([
      'SPF failed',
      'DKIM failed',
      'DMARC failed',
      'Spam',
    ])
  },
}

export const MalwareFailureHasNoRiskNote: Story = {
  args: {
    verdicts: { spf: 'pass', dkim: 'pass', dmarc: 'pass', spam: 'pass', virus: 'fail' },
  },
  play: async ({ canvasElement }) => {
    await expect(badgeLabels(canvasElement)).toEqual(['Pass', 'Pass', 'Pass', 'Pass', 'Fail'])
    await expect(riskNote(canvasElement)).toBeNull()
  },
}

export const UnconfirmedVerdicts: Story = {
  args: {
    verdicts: {
      spf: 'gray',
      dkim: 'processing_failed',
      dmarc: 'unknown',
      spam: 'gray',
      virus: 'processing_failed',
    },
  },
  play: async ({ canvasElement }) => {
    await expect(badgeLabels(canvasElement)).toEqual([
      'Inconclusive',
      'Check failed',
      'Not reported',
      'Inconclusive',
      'Check failed',
    ])
    await expect(riskNote(canvasElement)).toBeNull()
  },
}
