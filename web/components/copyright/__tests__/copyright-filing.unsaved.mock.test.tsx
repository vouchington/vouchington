import { act, fireEvent, screen } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createNavMock, navMockModule } from '@/test-helpers/next-navigation-mock'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'
import { CopyrightTargetLookupError } from '@/lib/api/client/copyright-target-lookup-error'
import { resolveCopyrightNoticeTargets } from '@/lib/api/client/copyright-notice-targets'
import { submitCopyrightGuestFiling } from '@/lib/api/client/copyright-guest'
import {
  createCopyrightAppeal,
  createCopyrightCounterNotice,
  createCopyrightEuNotice,
  createCopyrightEuRedress,
  createCopyrightNotice,
} from '@/lib/api/client/copyright-notices'
import { makeCopyrightEuNoticeResponse } from '@/test-helpers/api-responses/copyright'
import { makeCopyrightEuRedressResponse } from '@/test-helpers/api-responses/copyright-eu'
import { CopyrightEuComplaintForm } from '../copyright-eu-complaint-form'
import { CopyrightEuNoticeForm } from '../copyright-eu-notice-form'
import { CopyrightGuestFilingForm } from '../copyright-guest-filing-form'
import { CopyrightAppealForm } from '../copyright-appeal-form'
import { CopyrightNoticeForm } from '../copyright-notice-form'
import { CopyrightCounterNoticeForm } from '../copyright-response-forms'

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/lib/auth/context'), () => ({
  useAuth: () => ({ currentUser: { id: 'filer', roles: [] } as never, isAuthenticated: true }),
}))
vi.mock(import('@/hooks/use-turnstile-token'), () => ({
  useTurnstileToken: () => ({
    token: 'turnstile-token',
    reset: vi.fn<() => void>(),
    containerRef: vi.fn<(node: HTMLDivElement | null) => void>(),
    isError: false,
    alwaysApprove: true,
  }),
}))
vi.mock(import('@/components/shared/turnstile-field'), () => ({ TurnstileField: () => <span /> }))
vi.mock(import('@/hooks/use-content-limits'), () => ({ useContentLimits: () => null }))
vi.mock(import('@/lib/api/client/copyright-notice-targets'), async importOriginal => ({
  ...(await importOriginal()),
  resolveCopyrightNoticeTargets: vi.fn<typeof resolveCopyrightNoticeTargets>(),
}))
vi.mock(import('../copyright-filer-disclosure'), () => ({
  CopyrightFilerDisclosure: () => <span />,
}))
vi.mock(import('@/lib/api/client/copyright-guest'), () => ({
  submitCopyrightGuestFiling: vi.fn<VitestLooseMock>(),
}))
vi.mock(import('@/lib/api/client/copyright-notices'), () => ({
  createCopyrightAppeal: vi.fn<VitestLooseMock>(),
  createCopyrightCounterNotice: vi.fn<VitestLooseMock>(),
  createCopyrightEuNotice: vi.fn<VitestLooseMock>(),
  createCopyrightEuRedress: vi.fn<VitestLooseMock>(),
  createCopyrightNotice: vi.fn<VitestLooseMock>(),
}))

const nav = createNavMock()
const submit = () => fireEvent.submit(document.querySelector('form')!)

describe('copyright filing forms with unsent text', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    nav.reset()
    vi.mocked(submitCopyrightGuestFiling).mockResolvedValue({} as never)
    vi.mocked(createCopyrightAppeal).mockResolvedValue({ is_duplicate: false } as never)
    vi.mocked(createCopyrightCounterNotice).mockResolvedValue({ is_duplicate: false } as never)
    vi.mocked(createCopyrightEuNotice).mockResolvedValue(makeCopyrightEuNoticeResponse())
    vi.mocked(createCopyrightEuRedress).mockResolvedValue(makeCopyrightEuRedressResponse())
    vi.mocked(createCopyrightNotice).mockResolvedValue({
      copyright_notice: { id: 'notice-1' },
      is_duplicate: false,
    } as never)
  })

  it('asks for a hosted use URL alone until cleared or sent', async () => {
    renderWithSiteLink(<CopyrightNoticeForm />)
    const url = 'https://voucha.ai/discussion/post-1'
    typeInto('Hosted use URL', url)
    expect(asksThenStays()).toBe(true)
    typeInto('Hosted use URL', '')
    expect(asksThenStays()).toBe(false)
    typeInto('Hosted use URL', url)
    await act(async () => {
      submit()
    })
    expect(createCopyrightNotice).toHaveBeenCalledOnce()
    expect(asksThenStays()).toBe(false)
  })

  it('still asks for the link after a failed lookup', async () => {
    vi.mocked(resolveCopyrightNoticeTargets).mockRejectedValueOnce(
      new CopyrightTargetLookupError('not-found', 'Missing page'),
    )
    renderWithSiteLink(<CopyrightNoticeForm />)
    typeInto('Hosted use URL', 'https://voucha.ai/discussion/missing')
    fireEvent.click(screen.getByRole('button', { name: 'Find hosted material' }))
    expect(await screen.findByText(/could not find a vouchington page/i)).toBeInTheDocument()
    expect(asksThenStays()).toBe(true)
  })

  it.each([
    {
      name: 'EU notice',
      form: <CopyrightEuNoticeForm />,
      label: 'Copyrighted work',
      complete: () => fireEvent.click(screen.getByLabelText(/I believe in good faith/)),
    },
    {
      name: 'EU complaint',
      form: <CopyrightEuComplaintForm noticeId='notice-1' />,
      label: 'Why should this decision be changed?',
    },
    {
      name: 'US notice',
      form: <CopyrightNoticeForm />,
      label: 'Copyrighted work',
    },
    {
      name: 'appeal',
      form: (
        <CopyrightAppealForm
          noticeId='notice-1'
          targetIds={['target-1']}
        />
      ),
      label: 'Why should this action be changed?',
    },
    {
      name: 'counter-notice',
      form: (
        <CopyrightCounterNoticeForm
          noticeId='notice-1'
          targetIds={['target-1']}
        />
      ),
      label: 'Mailing address',
    },
    {
      name: 'guest filing',
      form: <CopyrightGuestFilingForm noticeId='notice-1' />,
      label: 'Statement',
      // It also needs the access token before it sends.
      complete: () => typeInto('Case access token', 'token'),
    },
  ])(
    '$name asks only while its text is unsent',
    async ({ form, label, complete = () => undefined }) => {
      renderWithSiteLink(form)
      expect(asksThenStays()).toBe(false)
      typeInto(label, 'A statement')
      expect(asksThenStays()).toBe(true)
      typeInto(label, '')
      expect(asksThenStays()).toBe(false)
      typeInto(label, 'A statement')
      complete()
      await act(async () => {
        submit()
      })
      expect(asksThenStays()).toBe(false)
    },
  )
})
