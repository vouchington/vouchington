import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { makeCopyrightStaffQueueItem } from '@/test-helpers/api-responses/copyright'
import { CopyrightStaffIntentRecovery } from './copyright-staff-intent-recovery'

const LONG_HOSTED_URL = 'https://voucha.ai/discussion/019f0000-0000-7000-8000-000000000001'

describe('CopyrightStaffIntentRecovery', () => {
  it('wraps failed recovery rows and breaks long hosted-use URLs on narrow viewports', () => {
    const notice = makeCopyrightStaffQueueItem({
      targets: [
        {
          id: 'target-1',
          placement_key: 'image-placement:1',
          placement_revision: 1,
          image_id: 'image-1',
          surface: 'post-image',
          provenance: null,
          hosted_use_url: LONG_HOSTED_URL,
        },
      ],
      action_intents: [
        {
          id: 'action-1',
          target_id: 'target-1',
          action: 'withhold',
          state: 'failed',
          failure_message: 'timeout',
        },
      ],
    })

    render(
      <CopyrightStaffIntentRecovery
        notice={notice}
        pending={false}
        submitRecovery={vi.fn<() => void>()}
      />,
    )

    expect(screen.getByRole('button', { name: 'Retry' }).parentElement).toHaveClass(
      'flex',
      'flex-wrap',
    )
    expect(screen.getByRole('link', { name: LONG_HOSTED_URL })).toHaveClass('break-all')
  })
})
