import '@/test-helpers/components/topics/type-attributes.mock-support'
import * as topics from '@/lib/api/client/topics'
import * as feedback from '@/lib/on-error'
import { makeTopic } from '@/test-helpers/api-responses'
import '@/test-helpers/next-navigation.mock-support'
import { BehaviorClient } from '../behavior-client'
import { waitFor, fireEvent, render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import type { TypeAttributes } from '../topic-edit-model'
import { TypeAttributesSection } from '../type-attributes-section'

vi.mock(
  import('@/components/shared/currency-select'),
  () =>
    ({
      CurrencySelect: ({
        id,
        value,
        onValueChange,
      }: {
        id: string
        value: string
        onValueChange: (value: 'jpy' | 'usd') => void
      }) => (
        <label>
          Currency
          <select
            id={id}
            aria-label='Currency'
            value={value}
            onChange={event => onValueChange(event.target.value as 'jpy' | 'usd')}
          >
            <option value='jpy'>JPY</option>
            <option value='usd'>USD</option>
          </select>
        </label>
      ),
    }) as unknown as typeof import('@/components/shared/currency-select'),
)

function editor({
  topicId,
  typeAttributes,
  onSubmit,
}: {
  topicId: string
  typeAttributes: TypeAttributes
  onSubmit: (data: TypeAttributes) => void
}) {
  return (
    <TypeAttributesSection
      topicId={topicId}
      currentTopicType='card'
      onTypeAttrSubmit={onSubmit}
      typeAttributes={typeAttributes}
      typeAttributeNames={{}}
      typeAttrSaving={false}
    />
  )
}

function StatusEditor() {
  const topic = makeTopic({
    id: 'status',
    topic_type: 'rewards_program_status',
    rewards_program_id: 'old',
  })
  return (
    <BehaviorClient
      id='status'
      topicType='rewards-program-status'
      initialData={{
        loading: false,
        topic,
        typeAttributes: { rewards_program_id: 'old', lifetime_version_id: 'prior', order_index: 1 },
      }}
    />
  )
}

describe('status program edits', () => {
  const cleared = { lifetime_version_id: null, order_index: 1 }
  function changeProgram() {
    const topic = makeTopic({
      id: 'status',
      topic_type: 'rewards_program_status',
      rewards_program_id: 'selected-id-for-rewards_program_id',
    })
    vi.spyOn(topics, 'fetchTopic').mockResolvedValue(null)
    const update = vi.spyOn(topics, 'updateTopic').mockResolvedValue({ topic })
    render(<StatusEditor />)
    fireEvent.click(screen.getByRole('button', { name: 'Select rewards_program_id' }))
    return update
  }
  it('shows the cleared lifetime immediately after a program-only save', async () => {
    vi.spyOn(topics, 'getTopicTypeAttributes').mockResolvedValue(cleared)
    changeProgram()
    const lifetime = () => screen.getByLabelText('lifetime_version_id value')
    expect(lifetime()).toHaveValue('prior')
    fireEvent.click(screen.getByRole('button', { name: /save type attributes/i }))
    await waitFor(() => expect(lifetime()).toHaveValue(''))
  })
  it.each(['success', 'failure'])(
    'keeps the draft order after partial save and refresh %s',
    async outcome => {
      vi.spyOn(feedback, 'default').mockReturnValue('')
      const refresh = vi.spyOn(topics, 'getTopicTypeAttributes')
      if (outcome === 'success') refresh.mockResolvedValue(cleared)
      else refresh.mockRejectedValue(new Error('refresh failed'))
      const patch = vi
        .spyOn(topics, 'updateTopicTypeAttributes')
        .mockRejectedValueOnce(new Error('order failed'))
        .mockResolvedValueOnce({ lifetime_version_id: null, order_index: 7 })
      const program = changeProgram()
      expect(screen.getByLabelText('lifetime_version_id value')).toHaveValue('prior')
      const order = screen.getByRole('spinbutton')
      fireEvent.change(order, { target: { value: '7' } })
      const save = screen.getByRole('button', { name: /save type attributes/i })
      fireEvent.click(save)
      await waitFor(() =>
        expect(screen.getByLabelText('lifetime_version_id value')).toHaveValue(''),
      )
      expect(refresh).toHaveBeenCalledWith('status', 'rewards-program-status')
      expect(screen.getByRole('spinbutton')).toHaveValue(7)
      fireEvent.click(save)
      await waitFor(() => expect(patch).toHaveBeenCalledTimes(2))
      expect(program).toHaveBeenCalledTimes(1)
      expect(patch).toHaveBeenLastCalledWith('status', 'rewards-program-status', { order_index: 7 })
    },
  )
  it('reports a saved program and retries only the replacement lifetime', async () => {
    vi.spyOn(topics, 'getTopicTypeAttributes').mockResolvedValue(cleared)
    const error = vi.spyOn(feedback, 'default').mockReturnValue('')
    const patch = vi
      .spyOn(topics, 'updateTopicTypeAttributes')
      .mockRejectedValueOnce(new Error('bad lifetime'))
      .mockResolvedValueOnce({ lifetime_version_id: 'selected-id-for-lifetime_version_id' })
    const program = changeProgram()
    fireEvent.click(screen.getByRole('button', { name: 'Select lifetime_version_id' }))
    const save = screen.getByRole('button', { name: /save type attributes/i })
    fireEvent.click(save)
    await waitFor(() =>
      expect(error).toHaveBeenCalledWith(
        expect.any(Error),
        expect.objectContaining({
          fallback: 'Program link saved. Retry saving the other attributes.',
        }),
      ),
    )
    fireEvent.click(save)
    await waitFor(() => expect(patch).toHaveBeenCalledTimes(2))
    expect(program).toHaveBeenCalledTimes(1)
    expect(patch).toHaveBeenLastCalledWith('status', 'rewards-program-status', {
      lifetime_version_id: 'selected-id-for-lifetime_version_id',
    })
  })
})

describe('TypeAttributesSection topic navigation', () => {
  it('refreshes the fee from the saved card and sends only subsequent changes', async () => {
    const onSubmit = vi.fn<VitestLooseMock>().mockResolvedValueOnce({
      typeAttributes: {
        bank_topic_id: 'selected-id-for-bank_topic_id',
        annual_fee: { amount: 900, currency: 'jpy' },
      },
      typeAttributeNames: {},
    })
    render(
      editor({
        topicId: 'a',
        typeAttributes: { bank_topic_id: 'bank-a', annual_fee: { amount: 100, currency: 'usd' } },
        onSubmit,
      }),
    )
    fireEvent.click(screen.getByRole('button', { name: 'Select bank_topic_id' }))
    const save = screen.getByRole('button', { name: /save type attributes/i })
    fireEvent.click(save)
    expect(await screen.findByDisplayValue('900')).toBeInTheDocument()
    expect(onSubmit).toHaveBeenCalledWith({ bank_topic_id: 'selected-id-for-bank_topic_id' })
    fireEvent.click(save)
    expect(onSubmit).toHaveBeenLastCalledWith({})
    fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'usd' } })
    fireEvent.click(save)
    expect(onSubmit).toHaveBeenLastCalledWith({ annual_fee: { amount: 90000, currency: 'usd' } })
    fireEvent.change(screen.getByRole('textbox', { name: /annual fee/i }), {
      target: { value: '' },
    })
    fireEvent.click(save)
    expect(onSubmit).toHaveBeenLastCalledWith({ annual_fee: null })
  })

  it('shows invalid annual fee drafts without submitting', () => {
    const onSubmit = vi.fn<VitestLooseMock>()
    render(
      editor({
        topicId: 'topic-a',
        typeAttributes: { annual_fee: null },
        onSubmit,
      }),
    )
    const annualFee = screen.getByRole('textbox', {
      name: /annual fee/i,
    }) as HTMLInputElement

    for (const invalidValue of ['1e2', '90071992547409.92']) {
      fireEvent.change(annualFee, { target: { value: invalidValue } })
      fireEvent.click(screen.getByRole('button', { name: /save type attributes/i }))

      expect(onSubmit).not.toHaveBeenCalled()
      expect(screen.getByRole('alert')).toHaveTextContent('Please enter a valid amount')
      expect(annualFee).toHaveAttribute('aria-invalid', 'true')
    }

    fireEvent.change(annualFee, { target: { value: '95' } })
    expect(screen.queryByRole('alert')).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: /save type attributes/i }))
    expect(onSubmit).toHaveBeenCalledWith({
      annual_fee: { amount: 9500, currency: 'usd' },
    })
  })

  it('preserves same-topic drafts but loads and submits each new topic state', () => {
    const onSubmit = vi.fn<VitestLooseMock>()
    const view = render(
      editor({
        topicId: 'topic-a',
        typeAttributes: {
          annual_fee: { amount: 1234, currency: 'usd' },
          bank_topic_id: 'bank-a',
        },
        onSubmit,
      }),
    )
    const annualFee = screen.getByRole('textbox', {
      name: /annual fee/i,
    }) as HTMLInputElement

    expect(annualFee.value).toBe('12.34')
    fireEvent.change(annualFee, { target: { value: '99.99' } })
    fireEvent.click(screen.getByRole('button', { name: 'Select bank_topic_id' }))

    view.rerender(
      editor({
        topicId: 'topic-a',
        typeAttributes: {
          annual_fee: { amount: 1234, currency: 'usd' },
          bank_topic_id: 'bank-a',
        },
        onSubmit,
      }),
    )
    expect(annualFee.value).toBe('99.99')
    expect(screen.getByRole('textbox', { name: 'bank_topic_id value' })).toHaveValue(
      'selected-id-for-bank_topic_id',
    )

    view.rerender(
      editor({
        topicId: 'topic-b',
        typeAttributes: {
          annual_fee: { amount: 550, currency: 'jpy' },
          bank_topic_id: 'bank-b',
        },
        onSubmit,
      }),
    )
    const topicBFee = screen.getByRole('textbox', {
      name: /annual fee/i,
    }) as HTMLInputElement
    expect(topicBFee.value).toBe('550')
    expect(topicBFee).toHaveAttribute('inputmode', 'decimal')
    expect(screen.getByRole('combobox', { name: 'Currency' })).toHaveValue('jpy')
    expect(screen.getByRole('textbox', { name: 'bank_topic_id value' })).toHaveValue('bank-b')

    fireEvent.click(screen.getByRole('button', { name: /save type attributes/i }))
    expect(onSubmit).toHaveBeenLastCalledWith({})

    onSubmit.mockClear()
    view.rerender(
      editor({
        topicId: 'topic-c',
        typeAttributes: { annual_fee: null, bank_topic_id: 'bank-c' },
        onSubmit,
      }),
    )
    const topicCFee = screen.getByRole('textbox', {
      name: /annual fee/i,
    }) as HTMLInputElement
    expect(topicCFee.value).toBe('')
    expect(topicCFee).toHaveAttribute('inputmode', 'decimal')
    expect(screen.getByRole('combobox', { name: 'Currency' })).toHaveValue('usd')

    fireEvent.click(screen.getByRole('button', { name: /save type attributes/i }))
    expect(onSubmit).toHaveBeenCalledWith({})
  })
})
