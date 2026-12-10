import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { BuiltInExperienceTemplateKey } from '@ts-shared/experiences'
import { ExperienceComposer } from '../experience-composer'
import type { StructuredDataState } from '../experience-fields-state'
import { getPostStructuredData } from '../post-form/structured-data'

vi.mock(
  import('../topic-autocomplete'),
  async importOriginal =>
    ({
      ...(await importOriginal()),
      TopicAutocomplete: ({
        id,
        onChange,
      }: {
        id?: string
        onChange: (id: string, name: string, topic?: { experience_template_key: string }) => void
      }) => (
        <div>
          <button
            type='button'
            onClick={() => onChange('', 'New')}
          >
            {id} edit
          </button>
          <button
            type='button'
            onClick={() =>
              onChange('new-card', 'New card', { experience_template_key: 'credit_card' })
            }
          >
            {id} same
          </button>
          <button
            type='button'
            onClick={() => onChange('bank', 'Bank', { experience_template_key: 'bank_account' })}
          >
            {id} bank
          </button>
          <button
            type='button'
            onClick={() =>
              onChange('university', 'University', { experience_template_key: 'university' })
            }
          >
            {id} different
          </button>
        </div>
      ),
    }) as typeof import('../topic-autocomplete'),
)

function renderComposer() {
  const changed = vi.fn<(data: StructuredDataState) => void>()
  function Form() {
    const [key, setKey] = useState<BuiltInExperienceTemplateKey | null>('credit_card')
    const [data, setData] = useState<StructuredDataState>({
      topic_ids: ['old-card', 'issuer', 'second-tag'],
      topic_names: { issuer: 'Issuer', 'second-tag': 'Second tag' },
      topic_name: 'Old card',
      attempt: 'apply',
      result: 'approved',
      application_date: '2026-10-01',
      occurred_precision: 'month',
      credit_score_range: '740-799',
    })
    return (
      <ExperienceComposer
        templateKey={key}
        onTemplateChange={setKey}
        data={data}
        onChange={next =>
          setData(previous => {
            const resolved = typeof next === 'function' ? next(previous) : next
            changed(resolved)
            return resolved
          })
        }
        saveToProfile={false}
        onSaveToProfileChange={() => {}}
        disabled={false}
        errors={{}}
        clearErrors={() => {}}
      />
    )
  }
  render(<Form />)
  return changed
}

describe('experience primary topic replacement', () => {
  it('keeps a draft and additional tags when the replacement has the same template', () => {
    const changed = renderComposer()
    fireEvent.click(screen.getByText('experience-primary-topic edit'))
    expect(changed.mock.lastCall?.[0]).toMatchObject({
      topic_ids: [],
      pending_topic_ids: ['issuer', 'second-tag'],
      result: 'approved',
      credit_score_range: '740-799',
    })
    fireEvent.click(screen.getByText('experience-primary-topic edit'))
    fireEvent.click(screen.getByText('experience-primary-topic same'))
    expect(changed.mock.lastCall?.[0]).toMatchObject({
      topic_ids: ['new-card', 'issuer', 'second-tag'],
      result: 'approved',
      application_date: '2026-10-01',
      credit_score_range: '740-799',
    })
    expect(changed.mock.lastCall?.[0]).not.toHaveProperty('pending_topic_ids')
  })

  it('preserves explicit profile clears in form state while omitting them from the post', () => {
    const changed = renderComposer()
    fireEvent.change(screen.getByLabelText('Credit score range'), { target: { value: '' } })
    fireEvent.change(screen.getByLabelText('Attempt'), {
      target: { value: 'credit_limit_increase' },
    })
    const data = changed.mock.lastCall![0]
    expect(data.credit_score_range).toBeNull()
    expect(
      getPostStructuredData({ structuredData: data, experienceTemplateKey: 'credit_card' }),
    ).not.toHaveProperty('credit_score_range')
  })

  it('preserves date and tags when switching to a financial template', () => {
    const changed = renderComposer()
    fireEvent.click(screen.getByText('experience-primary-topic edit'))
    fireEvent.click(screen.getByText('experience-primary-topic bank'))
    expect(changed.mock.lastCall?.[0]).toMatchObject({
      topic_ids: ['bank', 'issuer', 'second-tag'],
      application_date: '2026-10-01',
      occurred_precision: 'month',
    })
  })

  it('preserves the date and tags when changing templates', () => {
    const changed = renderComposer()
    fireEvent.click(screen.getByText('experience-primary-topic edit'))
    fireEvent.click(screen.getByText('experience-primary-topic different'))
    expect(changed.mock.lastCall?.[0]).toMatchObject({
      topic_ids: ['university', 'issuer', 'second-tag'],
      application_date: '2026-10-01',
      occurred_precision: 'month',
    })
    expect(changed.mock.lastCall?.[0]).not.toHaveProperty('credit_score_range')
    expect(changed.mock.lastCall?.[0]).not.toHaveProperty('result')
  })
})
