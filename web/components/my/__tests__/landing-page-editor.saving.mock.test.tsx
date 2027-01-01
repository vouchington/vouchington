import '@/test-helpers/components/path-breadcrumbs.mock-support'
import { makeLandingPageCandidatesResponse } from '@/test-helpers/api-responses/landing-pages'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { LandingPageEditor } from '../landing-page-editor'
import type { LandingPageWithItems } from '@/types/landing-pages'

const { mockUpdate } = vi.hoisted(() => ({ mockUpdate: vi.fn<VitestLooseMock>() }))

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ push: vi.fn<VitestLooseMock>(), replace: vi.fn<VitestLooseMock>() }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/on-error'), () => ({
  default: (_error: unknown, options: { fallback: string }) => options.fallback,
  onSuccess: vi.fn<VitestLooseMock>(),
}))

vi.mock(import('@/lib/api/client'), () => ({
  getMyLandingPageCandidatesClient: vi.fn<VitestLooseMock>(),
  deleteMyLandingPage: vi.fn<VitestLooseMock>(),
  replaceMyLandingPageItems: vi.fn<VitestLooseMock>(),
  setDefaultMyLandingPage: vi.fn<VitestLooseMock>(),
  updateMyLandingPage: mockUpdate,
}))

const page: LandingPageWithItems = {
  id: 'page-1',
  user_id: 'user-1',
  title: 'My Page',
  subtitle: 'A subtitle',
  slug: 'my-page',
  is_default: false,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
  items: [],
}

const candidatesData = makeLandingPageCandidatesResponse({
  candidates: { profile_links: [], reviews: [], referral_links: [] },
})

describe('LandingPageEditor while the page details save', () => {
  it('locks the details and keeps what was typed after a failure', async () => {
    const save = Promise.withResolvers<never>()
    mockUpdate.mockReturnValueOnce(save.promise)
    render(
      <LandingPageEditor
        initialPage={page}
        candidatesData={candidatesData}
        username='tester'
      />,
    )
    const fields = ['Title', 'Slug', 'Subtitle'].map(name => screen.getByLabelText(name))
    const subtitle = screen.getByLabelText('Subtitle')
    fireEvent.change(subtitle, { target: { value: 'Typed before saving' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save page details' }))

    await waitFor(() => expect(subtitle).toBeDisabled())
    for (const field of fields) expect(field).toBeDisabled()

    save.reject(new Error('Save failed'))
    await waitFor(() => expect(subtitle).toBeEnabled())
    for (const field of fields) expect(field).toBeEnabled()
    expect(subtitle).toHaveValue('Typed before saving')
  })
})
