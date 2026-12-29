import { asksThenStays, renderWithSiteLink } from '@/test-helpers/unsaved-changes'
import type { ReactNode } from 'react'
import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  expectInputEnterSubmits,
  expectTextareaCmdEnterSubmits,
} from '@/test-helpers/form-keyboard'
import { AboutClient } from '../about-client'
import { BehaviorClient } from '../behavior-client'
import { updateSpendingCategoryAttributes, updateTopic } from '@/lib/api/client/topics'
import type { Topic } from '@/types/topics'

vi.mock(
  import('next/navigation'),
  () =>
    ({
      useRouter: () => ({ replace: vi.fn<VitestLooseMock>() }),
    }) as unknown as typeof import('next/navigation'),
)

vi.mock(import('@/lib/api/client/topics'), () => ({
  getTopicTypeAttributes: vi.fn<VitestLooseMock>(),
  updateTopic: vi.fn<VitestLooseMock>(),
  updateTopicTypeAttributes: vi.fn<VitestLooseMock>(),
  updateSpendingCategoryAttributes: vi.fn<VitestLooseMock>(),
}))

vi.mock(
  import('@/components/ui/select'),
  () =>
    ({
      Select: ({
        children,
        onValueChange,
        value,
      }: {
        children: ReactNode
        onValueChange?: (value: string) => void
        value?: string
      }) => (
        <select
          aria-label='Type'
          value={value}
          onChange={event => onValueChange?.(event.target.value)}
        >
          {children}
        </select>
      ),
      SelectContent: ({ children }: { children: ReactNode }) => children,
      SelectItem: ({ children, value }: { children: ReactNode; value: string }) => (
        <option value={value}>{children}</option>
      ),
      SelectTrigger: ({ children }: { children: ReactNode }) => children,
      SelectValue: () => null,
    }) as unknown as typeof import('@/components/ui/select'),
)

vi.mock(
  import('sonner'),
  () =>
    ({
      toast: { success: vi.fn<VitestLooseMock>(), error: vi.fn<VitestLooseMock>() },
    }) as unknown as typeof import('sonner'),
)

const mockUpdateTopic = vi.mocked(updateTopic)

const baseTopic: Topic = {
  __entity_type: 'topic',
  id: 'topic-123',
  name: 'Original Topic',
  slug: 'original-topic',
  markdown: 'original markdown',
  aliases: [],
  topic_type: 'topic',
  is_noindexed: false,
  should_allow_reviews: true,
  created_at: '2026-01-01T00:00:00.000Z',
  hostname_id: null,
  hostname: null,
  logo_image_id: null,
  hero_image_id: null,
  rewards_program_id: null,
  referral_program_id: null,
  created_by: { account_type: null, id: 'u1', display_name: null, display_name_url_id: null },
  updated_by: { account_type: null, id: 'u1', display_name: null, display_name_url_id: null },
}

const baseInitialData = {
  isForeignTransaction: false,
  loadError: null,
  loading: false,
  spendingFrequency: '',
  topic: baseTopic,
  topicTypeValue: 'topic',
  typeAttributes: null,
  typeSaving: false,
}

describe('AboutClient — keyboard submit', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockUpdateTopic.mockResolvedValue({ topic: baseTopic } as Awaited<
      ReturnType<typeof updateTopic>
    >)
  })

  it('Enter on the basic-info name input submits via updateTopic', async () => {
    render(
      <AboutClient
        id='topic-123'
        topicType='topic'
        initialData={baseInitialData}
      />,
    )
    await screen.findByRole('heading', { level: 2, name: 'Basic Info' })

    mockUpdateTopic.mockResolvedValueOnce({
      topic: { ...baseTopic, name: 'Renamed Topic', markdown: 'Latest markdown' },
    })
    const input = screen.getByLabelText('Name') as HTMLInputElement
    fireEvent.change(input, { target: { value: 'Renamed Topic' } })

    void expectInputEnterSubmits({ input, onSubmit: mockUpdateTopic })

    await waitFor(() => {
      expect(mockUpdateTopic).toHaveBeenCalledWith(
        'topic-123',
        expect.objectContaining({ name: 'Renamed Topic' }),
      )
      expect(screen.getByLabelText('Markdown')).toHaveValue('Latest markdown')
    })
  })

  it('warns after a failed rename and accepts both returned fields after retry', async () => {
    mockUpdateTopic
      .mockRejectedValueOnce(new Error('failed'))
      .mockResolvedValueOnce({ topic: { ...baseTopic, name: 'Stored', markdown: 'Latest' } })
    renderWithSiteLink(
      <AboutClient
        id='topic-123'
        topicType='topic'
        initialData={baseInitialData}
      />,
    )
    const name = screen.getByLabelText('Name')
    fireEvent.change(name, { target: { value: 'Renamed' } })
    const save = screen.getByRole('button', { name: 'Save Basic Info' })
    fireEvent.click(save)
    await waitFor(() => expect(save).toBeEnabled())
    expect(name).toHaveValue('Renamed')
    expect(asksThenStays()).toBe(true)
    fireEvent.click(save)
    await waitFor(() => expect(name).toHaveValue('Stored'))
    expect(screen.getByLabelText('Markdown')).toHaveValue('Latest')
    expect(asksThenStays()).toBe(false)
  })

  it('locks both fields during a save and compares the next edit with the returned topic', async () => {
    const pending = Promise.withResolvers<Awaited<ReturnType<typeof updateTopic>>>()
    mockUpdateTopic.mockReturnValueOnce(pending.promise)
    render(
      <AboutClient
        id='topic-123'
        topicType='topic'
        initialData={baseInitialData}
      />,
    )
    const name = screen.getByLabelText('Name')
    const markdown = screen.getByLabelText('Markdown')
    fireEvent.change(name, { target: { value: 'Renamed Topic' } })
    const save = screen.getByRole('button', { name: 'Save Basic Info' })
    fireEvent.click(save)
    expect(name).toBeDisabled()
    expect(markdown).toBeDisabled()
    pending.resolve({
      topic: { ...baseTopic, name: 'Renamed Topic', markdown: 'Newer draft from another tab' },
    })
    await waitFor(() => expect(save).toBeEnabled())
    expect(markdown).toHaveValue('Newer draft from another tab')
    fireEvent.change(markdown, { target: { value: baseTopic.markdown } })
    fireEvent.click(save)
    await waitFor(() =>
      expect(mockUpdateTopic).toHaveBeenNthCalledWith(2, 'topic-123', {
        markdown: baseTopic.markdown,
      }),
    )
  })

  it('Cmd+Enter and Ctrl+Enter on the markdown textarea submit; plain Enter does not', async () => {
    render(
      <AboutClient
        id='topic-123'
        topicType='topic'
        initialData={baseInitialData}
      />,
    )
    await screen.findByRole('heading', { level: 2, name: 'Basic Info' })

    const textarea = screen.getByLabelText('Markdown') as HTMLTextAreaElement
    fireEvent.change(textarea, { target: { value: 'updated markdown' } })

    // Spy on the native submit event because the form's React onSubmit short-circuits
    // re-entry (saving state) between the three keydowns.
    const onSubmit = vi.fn<VitestLooseMock>()
    textarea.form!.addEventListener('submit', onSubmit)
    expectTextareaCmdEnterSubmits({ textarea, onSubmit })
  })
})

describe('BehaviorClient saves', () => {
  it('locks the topic type while saving and keeps the selection after failure', async () => {
    const pending = Promise.withResolvers<never>()
    mockUpdateTopic.mockReturnValueOnce(pending.promise)
    render(
      <BehaviorClient
        id='topic-123'
        topicType='topic'
        initialData={baseInitialData}
      />,
    )
    const type = screen.getByDisplayValue('Topic')
    fireEvent.change(type, { target: { value: 'bank_account' } })
    fireEvent.click(screen.getByRole('button', { name: 'Save Topic Type' }))

    expect(mockUpdateTopic).toHaveBeenCalledWith('topic-123', { topic_type: 'bank_account' })
    expect(type).toBeDisabled()
    pending.reject(new Error('Save failed'))
    await waitFor(() => expect(type).toBeEnabled())
    expect(type).toHaveValue('bank_account')
  })

  it('locks spending and visibility independently until each save returns', async () => {
    const flags = Promise.withResolvers<Awaited<ReturnType<typeof updateTopic>>>()
    const spending = Promise.withResolvers<Record<string, unknown>>()
    mockUpdateTopic.mockReturnValueOnce(flags.promise)
    vi.mocked(updateSpendingCategoryAttributes).mockReturnValueOnce(spending.promise)
    render(
      <BehaviorClient
        id='topic-123'
        topicType='topic'
        initialData={{ ...baseInitialData, spendingFrequency: 'monthly' }}
      />,
    )
    const noindex = screen.getByRole('checkbox', { name: /Exclude from search engines/ })
    const reviews = screen.getByRole('checkbox', { name: /Allow Reviews/i })
    const foreign = screen.getByRole('checkbox', { name: 'Is Foreign Transaction' })
    const frequency = screen.getByDisplayValue('Monthly')
    fireEvent.click(noindex)
    fireEvent.click(screen.getByRole('button', { name: 'Save Visibility' }))
    expect(noindex).toBeDisabled()
    expect(reviews).toBeDisabled()
    expect(foreign).toBeEnabled()

    fireEvent.click(foreign)
    fireEvent.click(screen.getByRole('button', { name: 'Save Spending Category' }))
    expect(foreign).toBeDisabled()
    expect(frequency).toBeDisabled()

    flags.resolve({ topic: baseTopic })
    await waitFor(() => expect(noindex).toBeEnabled())
    expect(noindex).not.toBeChecked()
    expect(frequency).toBeDisabled()
    spending.resolve({ is_foreign_transaction: true, default_spending_frequency: 'weekly' })
    await waitFor(() => expect(frequency).toBeEnabled())
    expect(frequency).toHaveValue('weekly')
    expect(foreign).toBeChecked()
  })
})
