import '@/test-helpers/components/path-breadcrumbs.mock-support'
import { makeLandingPageCandidatesResponse } from '@/test-helpers/api-responses/landing-pages'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, screen, fireEvent, waitFor } from '@testing-library/react'
import { LandingPageEditor } from '../landing-page-editor'
import type { LandingPageCandidates, LandingPageWithItems } from '@/types/landing-pages'

const toastMock = { success: vi.fn<VitestLooseMock>(), error: vi.fn<VitestLooseMock>() }
const routerMock = { push: vi.fn<VitestLooseMock>(), replace: vi.fn<VitestLooseMock>() }

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => routerMock,
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/on-error'), () => ({
  default: (_err: unknown, options: { fallback: string }) => {
    toastMock.error(options.fallback)
    return options.fallback
  },
  onSuccess: (message: string) => toastMock.success(message),
}))

vi.mock(import('@/lib/api/client'), () => ({
  getMyLandingPageCandidatesClient: vi.fn<VitestLooseMock>(),
  deleteMyLandingPage: vi.fn<VitestLooseMock>(),
  replaceMyLandingPageItems: vi.fn<VitestLooseMock>(),
  setDefaultMyLandingPage: vi.fn<VitestLooseMock>(),
  updateMyLandingPage: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('@/components/ui/select'),
  () =>
    ({
      Select: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
      SelectTrigger: () => null,
      SelectValue: () => null,
      SelectContent: () => null,
      SelectItem: () => null,
    }) as unknown as typeof import('@/components/ui/select'),
)

import {
  deleteMyLandingPage,
  replaceMyLandingPageItems,
  setDefaultMyLandingPage,
  updateMyLandingPage,
} from '@/lib/api/client'

const mockDelete = vi.mocked(deleteMyLandingPage)
const mockReplace = vi.mocked(replaceMyLandingPageItems)
const mockSetDefault = vi.mocked(setDefaultMyLandingPage)
const mockUpdate = vi.mocked(updateMyLandingPage)

function makePage(overrides?: Partial<LandingPageWithItems>): LandingPageWithItems {
  return {
    id: 'page-1',
    user_id: 'user-1',
    title: 'My Page',
    subtitle: 'A subtitle',
    slug: 'my-page',
    is_default: false,
    created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
    items: [{ id: 'item-1', type: 'link', label: 'Existing', url: 'https://existing.example' }],
    ...overrides,
  }
}

const candidates: LandingPageCandidates = { profile_links: [], reviews: [], referral_links: [] }
const candidatesData = makeLandingPageCandidatesResponse({ candidates })

function pw(container: HTMLElement, name: string): HTMLElement {
  const el = container.querySelector(`[data-pw="${name}"]`)
  if (!el) throw new Error(`missing data-pw="${name}"`)
  return el as HTMLElement
}

describe('LandingPageEditor', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUpdate.mockResolvedValue({ landing_page: makePage() } as never)
    mockReplace.mockResolvedValue({ landing_page: makePage(), item_limit: 100 } as never)
    mockSetDefault.mockResolvedValue({ landing_page: makePage({ is_default: true }) } as never)
    mockDelete.mockResolvedValue(undefined as never)
  })

  it('renders the editor with a preview link to the public slug page', () => {
    const { container } = render(
      <LandingPageEditor
        initialPage={makePage()}
        candidatesData={candidatesData}
        username='tester'
      />,
    )
    expect(pw(container, 'landing-page-editor')).toBeDefined()
    expect(pw(container, 'landing-page-editor-preview').getAttribute('href')).toBe(
      '/@tester/my-page',
    )
  })

  it("links to the page's analytics", () => {
    const { container } = render(
      <LandingPageEditor
        initialPage={makePage()}
        candidatesData={candidatesData}
        username='tester'
      />,
    )
    expect(pw(container, 'landing-page-editor')).toBeDefined()
    expect(pw(container, 'landing-page-editor-analytics').getAttribute('href')).toBe(
      '/my/landing-page/my-page/analytics',
    )
  })

  it('uses the bare username path for the default page preview', () => {
    const { container } = render(
      <LandingPageEditor
        initialPage={makePage({ is_default: true })}
        candidatesData={candidatesData}
        username='tester'
      />,
    )
    expect(pw(container, 'landing-page-editor-preview').getAttribute('href')).toBe('/@tester')
  })

  it('adds a free-form link draft item then saves content', async () => {
    const { container } = render(
      <LandingPageEditor
        initialPage={makePage({ items: [] })}
        candidatesData={candidatesData}
        username='tester'
      />,
    )
    const addButton = pw(container, 'landing-page-add-item-button') as HTMLButtonElement
    expect(addButton.disabled).toBe(true)

    fireEvent.change(pw(container, 'landing-page-add-link-label'), { target: { value: 'My Link' } })
    fireEvent.change(pw(container, 'landing-page-add-link-url'), {
      target: { value: 'https://example.com' },
    })
    expect(addButton.disabled).toBe(false)

    fireEvent.click(addButton)
    expect(screen.getByText('My Link')).toBeInTheDocument()

    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    fireEvent.click(pw(container, 'landing-page-save-content'))
    await waitFor(() => expect(mockReplace).toHaveBeenCalled())
    expect(toastMock.success).toHaveBeenCalledWith('Landing page content saved')
    expect(screen.queryByText('Unsaved changes')).toBeNull()
  })

  it('keeps the Add button disabled for an invalid (fragment) URL', () => {
    const { container } = render(
      <LandingPageEditor
        initialPage={makePage({ items: [] })}
        candidatesData={candidatesData}
        username='tester'
      />,
    )
    fireEvent.change(pw(container, 'landing-page-add-link-label'), { target: { value: 'Frag' } })
    fireEvent.change(pw(container, 'landing-page-add-link-url'), {
      target: { value: 'https://example.com/#section' },
    })
    expect((pw(container, 'landing-page-add-item-button') as HTMLButtonElement).disabled).toBe(true)
  })

  it('saves page details and navigates when the slug changes', async () => {
    mockUpdate.mockResolvedValue({ landing_page: makePage({ slug: 'renamed' }) } as never)
    const { container } = render(
      <LandingPageEditor
        initialPage={makePage()}
        candidatesData={candidatesData}
        username='tester'
      />,
    )
    fireEvent.change(container.querySelector('input#landing-page-slug') as HTMLInputElement, {
      target: { value: 'renamed' },
    })
    fireEvent.submit(container.querySelector('form') as HTMLFormElement)
    await waitFor(() => expect(mockUpdate).toHaveBeenCalledWith('page-1', { slug: 'renamed' }))
    await waitFor(() => expect(window.location.pathname).toBe('/my/landing-page/renamed'))
    expect(screen.queryByText('Unsaved changes')).toBeNull()
    window.history.replaceState(null, '', '/')
  })

  it('sets the page as default', async () => {
    render(
      <LandingPageEditor
        initialPage={makePage()}
        candidatesData={candidatesData}
        username='tester'
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Make default' }))
    await waitFor(() => expect(mockSetDefault).toHaveBeenCalledWith('page-1'))
  })

  it('deletes the page only after a confirmation, then navigates back to the index', async () => {
    render(
      <LandingPageEditor
        initialPage={makePage()}
        candidatesData={candidatesData}
        username='tester'
      />,
    )
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    expect(screen.getByRole('alertdialog', { name: 'Delete this page?' })).toBeInTheDocument()
    expect(mockDelete).not.toHaveBeenCalled()

    fireEvent.click(screen.getByRole('button', { name: 'Delete' }))
    await waitFor(() => expect(mockDelete).toHaveBeenCalledWith('page-1'))
    expect(routerMock.push).toHaveBeenCalledWith('/my/landing-pages')
    expect(screen.queryByText('Unsaved changes')).toBeNull()
  })

  it('forgets the leave destination when a pending save finishes', async () => {
    const save = Promise.withResolvers<Awaited<ReturnType<typeof replaceMyLandingPageItems>>>()
    mockReplace.mockReturnValueOnce(save.promise)
    const { container } = renderDraft(makePage())
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    fireEvent.click(pw(container, 'landing-page-save-content'))
    expect(mockReplace).toHaveBeenCalledOnce()
    fireEvent.click(screen.getByRole('link', { name: 'All pages' }))
    expect(screen.getByRole('alertdialog')).toBeInTheDocument()
    save.resolve({ landing_page: makePage({ items: [] }), item_limit: 100 })
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull())
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Edited' } })
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    expect(screen.queryByRole('alertdialog')).toBeNull()
  })

  it('guards reload and same-tab links only while the page has edits', () => {
    const { container } = render(
      <LandingPageEditor
        initialPage={makePage()}
        candidatesData={candidatesData}
        username='tester'
      />,
    )
    const canUnload = () => window.dispatchEvent(new Event('beforeunload', { cancelable: true }))
    expect(canUnload()).toBe(true)
    const title = screen.getByLabelText('Title')
    fireEvent.change(title, { target: { value: 'Edited' } })
    expect(canUnload()).toBe(false)
    const back = pw(container, 'landing-page-editor-back')
    fireEvent.click(back, { ctrlKey: true })
    expect(screen.queryByRole('alertdialog')).toBeNull()
    fireEvent.click(back)
    fireEvent.click(screen.getByRole('button', { name: 'Keep editing' }))
    expect(routerMock.push).not.toHaveBeenCalled()
    expect(canUnload()).toBe(false)
    fireEvent.change(title, { target: { value: 'My Page' } })
    expect(canUnload()).toBe(true)
  })

  function renderDraft(initialPage: LandingPageWithItems) {
    return render(
      <LandingPageEditor
        initialPage={initialPage}
        candidatesData={candidatesData}
        username='tester'
      />,
    )
  }

  it('removes a draft item', () => {
    renderDraft(makePage())
    expect(screen.getByText('Existing')).toBeInTheDocument()
    fireEvent.click(screen.getByRole('button', { name: 'Remove' }))
    expect(screen.queryByText('Existing')).toBeNull()
  })

  it('shows the save error and lets the member edit the draft again', async () => {
    mockReplace.mockRejectedValue(new Error('boom'))
    const page = makePage()
    page.items.push({ id: 'item-2', type: 'link', label: 'Hotels', url: 'https://example.com' })
    const { container } = renderDraft(page)
    fireEvent.click(pw(container, 'draft-items-list-remove'))
    expect(screen.getByText('Unsaved changes')).toBeInTheDocument()
    fireEvent.click(pw(container, 'landing-page-save-content'))
    expect(screen.getByRole('button', { name: 'Remove' })).toBeDisabled()
    await waitFor(() =>
      expect(toastMock.error).toHaveBeenCalledWith('Failed to save landing page content'),
    )
    expect(screen.getByRole('button', { name: 'Remove' })).toBeEnabled()
    expect(screen.getByText('Hotels')).toBeInTheDocument()
  })
})
