import { useState } from 'react'
import { CopyrightNoticeSubmit } from '@/components/copyright/copyright-notice-submit'
import { CopyrightNoticeTargetResults } from '@/components/copyright/copyright-notice-target-results'
import type { CopyrightNoticeResolvedTarget } from '@/lib/api/client/copyright-notice-targets'
import { useTranslations } from '@/lib/i18n/use-translations'
import { expect, within } from 'storybook/test'
import type { Meta, StoryObj } from '@storybook/nextjs-vite'
import {
  CopyrightAppealForm,
  TargetScopeSelector,
} from '@/components/copyright/copyright-appeal-form'
import { CopyrightCounterNoticeForm } from '@/components/copyright/copyright-response-forms'
import { CopyrightGuestFilingForm } from '@/components/copyright/copyright-guest-filing-form'
import { CopyrightNoticeTargetPicker } from '@/components/copyright/copyright-notice-target-picker'

export default { title: 'Copyright/Response Forms' } satisfies Meta
export const Appeal: StoryObj = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('button', { name: 'Submit appeal' }),
    ).toBeDisabled()
  },
  render: () => (
    <CopyrightAppealForm
      noticeId='notice-1'
      targetIds={['target-1']}
    />
  ),
}
export const CounterNotice: StoryObj = {
  render: () => (
    <CopyrightCounterNoticeForm
      noticeId='notice-1'
      targetIds={['target-1']}
    />
  ),
}
export const GuestFiling: StoryObj = {
  render: () => <CopyrightGuestFilingForm noticeId='notice-1' />,
}
export const SelectedMaterial: StoryObj = {
  render: () => (
    <TargetScopeSelector
      targetIds={['target-1', 'target-2']}
      selectedTargetIds={['target-1']}
      onChange={() => undefined}
    />
  ),
}
export const FindHostedMaterial: StoryObj = {
  render: () => (
    <CopyrightNoticeTargetPicker
      targets={[]}
      onChange={() => undefined}
    />
  ),
}

const images: CopyrightNoticeResolvedTarget[] = ['Sunrise', 'Sunset'].map((caption, index) => ({
  surface: 'post-image',
  post_id: 'post-1',
  image_id: `image-${index}`,
  target_url: 'https://voucha.ai/discussion/post-1',
  order_index: index,
  caption,
}))

function NoticeSelection() {
  const t = useTranslations()
  const [targets, setTargets] = useState<CopyrightNoticeResolvedTarget[]>([])
  return (
    <div className='space-y-6'>
      <CopyrightNoticeTargetResults
        instanceId='notice-selection'
        resolvedTargets={images}
        targets={targets}
        onChange={setTargets}
        maxTargets={1}
      />
      <CopyrightNoticeSubmit
        pending={false}
        missing={targets.length ? [] : [t('copyright.noticeForm.missingTarget')]}
      />
    </div>
  )
}

export const NoticeImageLimit: StoryObj = {
  render: () => <NoticeSelection />,
  play: async ({ canvasElement, userEvent }) => {
    const canvas = within(canvasElement)
    const submit = canvas.getByRole('button')
    const first = canvas.getByLabelText('Hosted image 1: Sunrise')
    const second = within(canvas.getByLabelText('Hosted image 2: Sunset')).getByRole('checkbox')
    await expect(submit).toBeDisabled()
    await userEvent.click(first)
    await expect(second).toBeDisabled()
    await expect(submit).toBeEnabled()
  },
}
