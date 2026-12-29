import { vi } from 'vitest'
const { mockSubmitReport, mockToastError } = vi.hoisted(() => ({
  mockSubmitReport: vi.fn<VitestLooseMock>(),
  mockToastError: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('@/lib/api/client/reports'),
  () =>
    ({
      submitReport: mockSubmitReport,
      MODERATION_REPORT_REASON_OPTIONS: [
        { value: 'spam', label: 'Spam' },
        { value: 'harassment', label: 'Harassment' },
        { value: 'misinformation', label: 'Misinformation' },
        { value: 'illegal_content', label: 'Illegal content' },
        { value: 'vote_manipulation', label: 'Vote manipulation' },
        { value: 'proof', label: 'Ask for proof' },
        { value: 'other', label: 'Other' },
      ],
    }) as unknown as typeof import('@/lib/api/client/reports'),
)

vi.mock(
  import('sonner'),
  () =>
    ({
      toast: { error: mockToastError },
    }) as unknown as typeof import('sonner'),
)
export { mockSubmitReport, mockToastError }
