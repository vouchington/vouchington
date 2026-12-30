import { ApiError } from '@vouchington/api-client'
import { createTranslator } from '@ts-shared/ui-messages'
import { frMessages } from '@ts-shared/test-helpers/locale-catalogs.mts'
import { toast } from 'sonner'
import {
  deleteMyLandingPage,
  replaceMyLandingPageItems,
  setDefaultMyLandingPage,
} from '@/lib/api/client'
import { makeLandingPageCandidatesResponse } from '@/test-helpers/api-responses/landing-pages'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { act, renderHook } from '@testing-library/react'
import { useLandingPageEditorController } from '../landing-page-editor-controller'
import type {
  LandingPageCandidates,
  LandingPageItem,
  LandingPageWithItems,
} from '@/types/landing-pages'

const routerMock = { push: vi.fn<VitestLooseMock>(), replace: vi.fn<VitestLooseMock>() }

vi.mock(
  import('next/navigation'),
  () => ({ useRouter: () => routerMock }) as unknown as typeof import('next/navigation'),
)
vi.mock(import('@/lib/i18n/use-translations'), async importOriginal => ({
  ...(await importOriginal()),
  useTranslations: () => createTranslator('fr', frMessages),
}))
vi.mock(
  import('sonner'),
  async importOriginal =>
    ({
      ...(await importOriginal()),
      toast: { error: vi.fn<VitestLooseMock>(), success: vi.fn<VitestLooseMock>() },
    }) as unknown as typeof import('sonner'),
)
vi.mock(import('@/lib/api/client'), () => ({
  getMyLandingPageCandidatesClient: vi.fn<VitestLooseMock>(),
  deleteMyLandingPage: vi.fn<VitestLooseMock>(),
  replaceMyLandingPageItems: vi.fn<VitestLooseMock>(),
  setDefaultMyLandingPage: vi.fn<VitestLooseMock>(),
  updateMyLandingPage: vi.fn<VitestLooseMock>(),
}))

const review = {
  id: 'private-review',
  title: 'Saved review',
  declared_language: null,
  lingua_rs_detected_language: null,
  slug: null,
  markdown: '',
  created_at: '',
  review_topic_ratings: [
    { topic_id: 'topic', topic_name: 'Topic', topic_slug: 'topic', rating: 5, order_index: 0 },
  ],
}

const items: LandingPageItem[] = [
  { id: 'a', type: 'link', label: 'A', url: 'https://a.example' },
  { id: 'b', type: 'link', label: 'B', url: 'https://b.example' },
]

const page: LandingPageWithItems = {
  id: 'page-1',
  user_id: 'user-1',
  title: 'My Page',
  subtitle: null,
  slug: 'my-page',
  is_default: true,
  created_at: new Date().toISOString(),
  updated_at: new Date().toISOString(),
  items,
}

const candidates: LandingPageCandidates = { profile_links: [], reviews: [], referral_links: [] }
const candidatesData = makeLandingPageCandidatesResponse({ candidates })

function setup() {
  return renderHook(() => useLandingPageEditorController(page, candidatesData))
}

describe('useLandingPageEditorController', () => {
  beforeEach(() => vi.clearAllMocks())

  it.each(['handleSetDefault', 'handleDelete'] as const)(
    'keeps edits and explains a missing page in French for %s',
    async action => {
      const request = action === 'handleSetDefault' ? setDefaultMyLandingPage : deleteMyLandingPage
      vi.mocked(request).mockRejectedValueOnce(new ApiError('Landing page not found', 404))
      const { result } = renderHook(() =>
        useLandingPageEditorController({ ...page, is_default: false }, candidatesData),
      )
      act(() => result.current.setTitle('Mon brouillon'))
      await act(() => result.current[action]())
      expect(toast.error).toHaveBeenCalledWith(
        'Cette entrée n’est plus disponible. Copiez vos modifications avant de recharger la page.',
      )
      expect(result.current.title).toBe('Mon brouillon')
      expect(result.current.loading).toBe(false)
      expect(result.current.dirty).toBe(true)
      expect(routerMock.push).not.toHaveBeenCalled()
    },
  )

  it.each([
    ['handleDelete', 'Impossible de supprimer la page de destination'],
    ['handleSetDefault', 'Impossible de définir la page de destination par défaut'],
  ] as const)(
    'keeps the action-specific fallback for a server failure in %s',
    async (action, message) => {
      const request = action === 'handleDelete' ? deleteMyLandingPage : setDefaultMyLandingPage
      vi.mocked(request).mockRejectedValueOnce(new ApiError('Server error', 503))
      const { result } = renderHook(() =>
        useLandingPageEditorController({ ...page, is_default: false }, candidatesData),
      )
      await act(() => result.current[action]())
      expect(toast.error).toHaveBeenCalledWith(message)
      expect(result.current.loading).toBe(false)
      expect(routerMock.push).not.toHaveBeenCalled()
    },
  )

  it('keeps the unsaved order and explains a grouped rating mismatch in French', async () => {
    vi.mocked(replaceMyLandingPageItems).mockRejectedValueOnce(
      new ApiError('Review does not match the selected topic', 400, {
        code: 'LANDING_PAGE_REVIEW_TOPIC_MISMATCH',
      }),
    )
    const group: LandingPageItem = {
      id: 'group',
      type: 'topic_group',
      topic: { id: 'topic', name: 'Topic', slug: 'topic', topic_type: 'topic' },
      entries: [{ id: 'entry', type: 'review', review }],
    }
    const { result } = renderHook(() =>
      useLandingPageEditorController({ ...page, items: [group, items[0]!] }, candidatesData),
    )
    act(() => result.current.moveItem(0, 1))
    await act(() => result.current.handleSaveItems())
    expect(toast.error).toHaveBeenCalledWith(
      'Un avis ne donne plus de note à ce sujet. Modifiez l’avis ou retirez-le du groupe.',
    )
    expect(result.current.draftItems).toEqual([items[0], group])
    expect(result.current.loading).toBe(false)
    expect(result.current.dirty).toBe(true)
  })

  it('clears the warning when edits are undone', () => {
    const { result } = setup()
    expect(result.current.dirty).toBe(false)
    act(() => result.current.setTitle('Changed'))
    expect(result.current.dirty).toBe(true)
    act(() => result.current.setTitle(page.title))
    expect(result.current.dirty).toBe(false)
    act(() => result.current.setSubtitle('New'))
    expect(result.current.dirty).toBe(true)
    act(() => result.current.setSubtitle(''))
    expect(result.current.dirty).toBe(false)
    act(() => result.current.moveItem(0, 1))
    expect(result.current.dirty).toBe(true)
    act(() => result.current.moveItem(1, -1))
    expect(result.current.dirty).toBe(false)
  })

  it('keeps hydrated reviews in the draft without offering ineligible ones to add again', () => {
    const saved: LandingPageItem = { id: 'saved', type: 'review', review }
    const { result } = renderHook(() =>
      useLandingPageEditorController({ ...page, items: [saved] }, candidatesData),
    )
    expect(result.current.draftItems).toEqual([saved])
    act(() => result.current.removeItem(0))
    expect(result.current.itemOptions.availableReviews).toEqual([])
    expect(result.current.itemOptions.topicOptions).toEqual([])
    act(() => result.current.handleSetAddType('review'))
    act(() => result.current.setSelectedCandidateId(review.id))
    act(() => result.current.handleAddItem())
    expect(result.current.draftItems).toEqual([])
  })

  it('clears selection state when the add type changes', () => {
    const { result } = setup()
    act(() => result.current.setSelectedCandidateId('x'))
    act(() => result.current.setSelectedTopicId('t'))
    act(() => result.current.handleSetAddType('profile_link'))
    expect(result.current.addType).toBe('profile_link')
    expect(result.current.selectedCandidateId).toBe('')
    expect(result.current.selectedTopicId).toBe('')
  })

  it('clears group selections when the topic changes', () => {
    const { result } = setup()
    act(() => result.current.setSelectedGroupReviewIds(['r']))
    act(() => result.current.setSelectedTopicId('t'))
    expect(result.current.selectedTopicId).toBe('t')
    expect(result.current.selectedGroupReviewIds).toEqual([])
  })

  it('adds a free-form link and resets the link fields', () => {
    const { result } = setup()
    act(() => result.current.setLinkLabel('New'))
    act(() => result.current.setLinkUrl('https://new.example'))
    act(() => result.current.handleAddItem())
    expect(result.current.draftItems).toHaveLength(3)
    expect(result.current.linkLabel).toBe('')
    expect(result.current.linkUrl).toBe('')
  })

  it('moves and removes draft items', () => {
    const { result } = setup()
    act(() => result.current.moveItem(1, -1))
    expect(result.current.draftItems[0]!.id).toBe('b')
    act(() => result.current.removeItem(0))
    expect(result.current.draftItems).toHaveLength(1)
    expect(result.current.draftItems[0]!.id).toBe('a')
  })

  it('exposes group-entry move/remove handlers without throwing on non-group items', () => {
    const { result } = setup()
    act(() => result.current.moveGroupEntry(0, 0, 1))
    act(() => result.current.removeGroupEntry(0, 0))
    expect(result.current.draftItems).toHaveLength(2)
  })
})
