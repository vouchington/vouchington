import { describe, it, expect, vi } from 'vitest'
import { render } from '@testing-library/react'
import { LandingPageItemEditor } from './item-picker'
import type { LandingPageItemOptions, LandingPageAddType } from './options'

vi.mock(
  import('@/components/ui/select'),
  () =>
    ({
      Select: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
      SelectTrigger: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
      SelectValue: () => null,
      SelectContent: () => null,
      SelectItem: () => null,
    }) as unknown as typeof import('@/components/ui/select'),
)

const emptyOptions: LandingPageItemOptions = {
  availableProfileLinks: [],
  availableReviews: [],
  availableReferralLinks: [],
  availableGroupReviews: [],
  availableGroupReferralLinks: [],
  topicOptions: [],
}

const noop = () => undefined

function renderEditor(overrides: {
  addType: LandingPageAddType
  options?: LandingPageItemOptions
  selectedCandidateId?: string
  selectedTopicId?: string
  linkLabel?: string
  linkUrl?: string
  selectedGroupReviewIds?: string[]
  itemLimit?: number
  draftItems?: import('@/types/landing-pages').LandingPageItem[]
}) {
  return render(
    <LandingPageItemEditor
      loading={false}
      itemLimit={overrides.itemLimit ?? 100}
      hasNextPage={false}
      loadingCandidates={false}
      candidatesError={false}
      onLoadMore={noop}
      addType={overrides.addType}
      selectedCandidateId={overrides.selectedCandidateId ?? ''}
      selectedTopicId={overrides.selectedTopicId ?? ''}
      selectedGroupReviewIds={overrides.selectedGroupReviewIds ?? []}
      selectedGroupReferralIds={[]}
      options={overrides.options ?? emptyOptions}
      linkLabel={overrides.linkLabel ?? ''}
      linkUrl={overrides.linkUrl ?? ''}
      onAddTypeChange={noop}
      setSelectedCandidateId={noop}
      setSelectedTopicId={noop}
      setSelectedGroupReviewIds={noop}
      setSelectedGroupReferralIds={noop}
      setLinkLabel={noop}
      setLinkUrl={noop}
      onAddItem={noop}
      onSaveItems={noop}
      draftItems={overrides.draftItems ?? []}
      moveItem={noop}
      removeItem={noop}
      moveGroupEntry={noop}
      removeGroupEntry={noop}
    />,
  )
}

function addButton(container: HTMLElement): HTMLButtonElement {
  return container.querySelector('[data-pw="landing-page-add-item-button"]') as HTMLButtonElement
}

function emptyHint(container: HTMLElement): Element | null {
  return container.querySelector('[data-pw="landing-page-add-item-empty-hint"]')
}

describe('LandingPageItemEditor add-item gating', () => {
  it('blocks additions at the item limit while allowing existing items to be saved', () => {
    const { container } = renderEditor({
      addType: 'link',
      linkLabel: 'New',
      linkUrl: 'https://example.com',
      itemLimit: 1,
      draftItems: [{ id: 'existing', type: 'link', label: 'Existing', url: 'https://example.com' }],
    })
    expect(addButton(container).disabled).toBe(true)
    expect(
      (container.querySelector('[data-pw="landing-page-save-content"]') as HTMLButtonElement)
        .disabled,
    ).toBe(false)
  })

  it('counts a topic group and each of its entries toward the limit', () => {
    const review = {
      id: 'review',
      title: 'Review',
      declared_language: null,
      lingua_rs_detected_language: null,
      slug: null,
      markdown: '',
      created_at: '',
      review_topic_ratings: [],
    }
    const { container } = renderEditor({
      addType: 'link',
      linkLabel: 'New',
      linkUrl: 'https://example.com',
      itemLimit: 2,
      draftItems: [
        {
          id: 'group',
          type: 'topic_group',
          topic: { id: 'topic', name: 'Topic', slug: 'topic', topic_type: 'topic' },
          entries: [{ id: 'entry', type: 'review', review }],
        },
      ],
    })
    expect(addButton(container).disabled).toBe(true)
  })

  it('disables Add and shows hint for empty profile_link pool', () => {
    const { container } = renderEditor({ addType: 'profile_link' })
    expect(addButton(container).disabled).toBe(true)
    expect(emptyHint(container)?.textContent).toMatch(/No profile links/)
  })

  it('disables Add and shows hint for empty review pool', () => {
    const { container } = renderEditor({ addType: 'review' })
    expect(addButton(container).disabled).toBe(true)
    expect(emptyHint(container)?.textContent).toMatch(/No public reviews/)
  })

  it('disables Add and shows hint for empty referral_link pool', () => {
    const { container } = renderEditor({ addType: 'referral_link' })
    expect(addButton(container).disabled).toBe(true)
    expect(emptyHint(container)?.textContent).toMatch(/No active referral links/)
  })

  it('disables Add and shows hint for empty topic_group pool', () => {
    const { container } = renderEditor({ addType: 'topic_group' })
    expect(addButton(container).disabled).toBe(true)
    expect(emptyHint(container)?.textContent).toMatch(/No topics/)
  })

  it('disables Add and says why when a topic has no entries left', () => {
    const options: LandingPageItemOptions = {
      ...emptyOptions,
      topicOptions: [{ id: 't1', name: 'Topic 1', slug: 'topic-1', topic_type: 'topic' }],
    }
    const { container } = renderEditor({ addType: 'topic_group', options, selectedTopicId: 't1' })
    expect(addButton(container).disabled).toBe(true)
    expect(emptyHint(container)?.textContent).toBe(
      'All your reviews and referral links for this topic are already on the page.',
    )
  })

  it('enables Add for topic_group with a selected topic and a checked entry', () => {
    const options: LandingPageItemOptions = {
      ...emptyOptions,
      topicOptions: [{ id: 't1', name: 'Topic 1', slug: 'topic-1', topic_type: 'topic' }],
    }
    const { container } = renderEditor({
      addType: 'topic_group',
      options,
      selectedTopicId: 't1',
      selectedGroupReviewIds: ['r1'],
    })
    expect(addButton(container).disabled).toBe(false)
  })

  it('enables Add for a valid link and renders the link fields', () => {
    const { container } = renderEditor({
      addType: 'link',
      linkLabel: 'My Link',
      linkUrl: 'https://example.com',
    })
    expect(container.querySelector('[data-pw="landing-page-add-link-label"]')).not.toBeNull()
    expect(container.querySelector('[data-pw="landing-page-add-link-url"]')).not.toBeNull()
    expect(addButton(container).disabled).toBe(false)
  })

  it('disables Add for a profile_link with a selectable candidate but no selection', () => {
    const options: LandingPageItemOptions = {
      ...emptyOptions,
      availableProfileLinks: [
        {
          id: 'pl-1',
          user_id: 'u1',
          link_type: 'url',
          sort_order: 0,
          url: 'https://x.example',
          handle: null,
          name: 'X',
          image_id: null,
          created_at: '',
          updated_at: '',
        },
      ],
    }
    const { container } = renderEditor({ addType: 'profile_link', options })
    expect(addButton(container).disabled).toBe(true)
    expect(emptyHint(container)).toBeNull()
  })
})
