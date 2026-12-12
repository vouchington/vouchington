import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import type { BuiltInExperienceTemplateKey } from '@ts-shared/experiences'
import type { FinancialProfile } from '@/types/my'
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
          {(
            [
              ['edit', '', 'New'],
              ['same', 'new-card', 'New card', 'credit_card'],
              ['bank', 'bank', 'Bank', 'bank_account'],
              ['untemplated', 'hiking', 'Hiking'],
              ['another untemplated', 'cycling', 'Cycling'],
              ['different', 'university', 'University', 'university'],
            ] as const
          ).map(([label, topicId, name, template]) => (
            <button
              key={label}
              type='button'
              onClick={() =>
                onChange(
                  topicId,
                  name,
                  template ? { experience_template_key: template } : undefined,
                )
              }
            >
              {id} {label}
            </button>
          ))}
        </div>
      ),
    }) as typeof import('../topic-autocomplete'),
)

function renderComposer(profile?: FinancialProfile, savedOutcome?: string) {
  const changed = vi.fn<(data: StructuredDataState) => void>()
  const savedData =
    savedOutcome === undefined
      ? undefined
      : {
          topic_ids: ['old-card'],
          topic_name: 'Old card',
          topic_template_key: 'credit_card',
          application_date: '2026-10-01',
          outcome_text: savedOutcome,
        }
  function Form() {
    const [key, setKey] = useState<BuiltInExperienceTemplateKey | null>(
      savedData ? null : 'credit_card',
    )
    const [data, setData] = useState<StructuredDataState>(
      savedData ?? {
        topic_ids: ['old-card', 'issuer', 'second-tag'],
        topic_names: { issuer: 'Issuer', 'second-tag': 'Second tag' },
        topic_name: 'Old card',
        attempt: 'apply',
        result: 'approved',
        application_date: '2026-10-01',
        occurred_precision: 'month',
        credit_score_range: '740-799',
      },
    )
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
        profile={profile}
        savedExperience={
          savedData ? { experience_template_key: null, structured_data: savedData } : undefined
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
  it('keeps the saved free-form format when the author clears the outcome and changes topic', () => {
    renderComposer(undefined, 'A saved outcome')
    fireEvent.change(screen.getByLabelText('What happened?'), { target: { value: '' } })
    fireEvent.click(screen.getByText('experience-primary-topic edit'))
    fireEvent.click(screen.getByText('experience-primary-topic different'))
    expect(screen.getByLabelText('Report format')).toHaveValue('')
    expect(screen.getByLabelText('What happened?')).toHaveValue('')
  })

  it('opens the replacement topic’s template when the previous topic never offered one', () => {
    renderComposer()
    fireEvent.click(screen.getByText('experience-primary-topic untemplated'))
    expect(screen.getByLabelText('What happened?')).toHaveValue('')
    fireEvent.click(screen.getByText('experience-primary-topic edit'))
    fireEvent.click(screen.getByText('experience-primary-topic different'))
    expect(screen.getByLabelText('Report format')).toHaveValue('university')
    expect(screen.getByLabelText('Attempt')).toBeVisible()
  })

  it('keeps the selected free-form report and outcome when replacing the primary topic', () => {
    const changed = renderComposer()
    fireEvent.change(screen.getByLabelText('Report format'), { target: { value: '' } })
    fireEvent.click(screen.getByText('experience-primary-topic edit'))
    fireEvent.click(screen.getByText('experience-primary-topic same'))
    expect(screen.getByLabelText('Report format')).toHaveValue('')
    fireEvent.change(screen.getByLabelText('What happened?'), {
      target: { value: 'The original offer was withdrawn' },
    })
    fireEvent.click(screen.getByText('experience-primary-topic edit'))
    fireEvent.click(screen.getByText('experience-primary-topic different'))
    expect(screen.getByLabelText('Report format')).toHaveValue('')
    expect(screen.getByLabelText('What happened?')).toHaveValue('The original offer was withdrawn')
    expect(changed.mock.lastCall?.[0]).toMatchObject({
      topic_ids: ['university', 'issuer', 'second-tag'],
      topic_template_key: 'university',
      outcome_text: 'The original offer was withdrawn',
    })
    fireEvent.click(screen.getByText('experience-primary-topic edit'))
    fireEvent.click(screen.getByText('experience-primary-topic different'))
    expect(screen.getByLabelText('What happened?')).toHaveValue('The original offer was withdrawn')
  })

  it('can submit a free-form report on the same topic and restores the template draft on return', () => {
    const changed = renderComposer()
    const format = screen.getByLabelText('Report format')
    fireEvent.change(format, { target: { value: '' } })
    expect(screen.queryByLabelText('Attempt')).not.toBeInTheDocument()
    fireEvent.change(screen.getByLabelText('What happened?'), {
      target: { value: 'The offer was withdrawn' },
    })
    expect(
      getPostStructuredData({
        structuredData: changed.mock.lastCall![0],
        experienceTemplateKey: null,
      }),
    ).toEqual({
      topic_ids: ['old-card', 'issuer', 'second-tag'],
      outcome_text: 'The offer was withdrawn',
      application_date: '2026-10-01',
      occurred_precision: 'month',
    })
    fireEvent.change(format, { target: { value: 'credit_card' } })
    expect(changed.mock.lastCall?.[0]).toMatchObject({ attempt: 'apply', result: 'approved' })
    expect(changed.mock.lastCall?.[0]).not.toHaveProperty('outcome_text')
  })

  it('explains when an untagged topic drops the preselected guide template', () => {
    function GuideForm() {
      const [key, setKey] = useState<BuiltInExperienceTemplateKey | null>('university')
      const [data, setData] = useState<StructuredDataState>({})
      return (
        <ExperienceComposer
          templateKey={key}
          onTemplateChange={setKey}
          data={data}
          onChange={setData}
          saveToProfile={false}
          onSaveToProfileChange={() => {}}
          disabled={false}
          errors={{}}
          clearErrors={() => {}}
        />
      )
    }
    render(<GuideForm />)
    expect(screen.getByText('University')).toBeVisible()
    expect(screen.queryByLabelText('Attempt')).not.toBeInTheDocument()
    const notice = screen.getByRole('status')
    expect(notice).toBeEmptyDOMElement()
    fireEvent.click(screen.getByText('experience-primary-topic untemplated'))
    expect(notice).toHaveTextContent('This topic only accepts free-form experiences.')
    expect(screen.getByLabelText('What happened?')).toBeVisible()
    fireEvent.click(screen.getByText('experience-primary-topic edit'))
    expect(notice).toBeEmptyDOMElement()
    fireEvent.click(screen.getByText('experience-primary-topic another untemplated'))
    expect(screen.getByRole('status')).toBe(notice)
    expect(notice).toHaveTextContent('This topic only accepts free-form experiences.')
    fireEvent.click(screen.getByText('experience-primary-topic edit'))
    fireEvent.click(screen.getByText('experience-primary-topic different'))
    expect(screen.getByLabelText('Report format')).toHaveValue('university')
    expect(screen.getByRole('status')).toBe(notice)
    expect(notice).toBeEmptyDOMElement()
  })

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

  it('does not synthesize profile clears after a bank currency round trip and later edits', () => {
    const profile: FinancialProfile = {
      user_id: 'user-1',
      currency: 'usd',
      credit_score_range: null,
      stated_income_range: { minimum: { amount: 5000000, currency: 'usd' }, maximum: null },
      total_credit_limit: { amount: 1000000, currency: 'usd' },
      years_of_credit_history: null,
      hard_inquiries_12m: null,
      cards_opened_24m: null,
      updated_at: '2026-01-01T00:00:00Z',
    }
    const changed = renderComposer(profile)
    fireEvent.click(screen.getByText('experience-primary-topic bank'))
    fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'cad' } })
    fireEvent.change(screen.getByLabelText('Currency'), { target: { value: 'usd' } })
    fireEvent.change(screen.getByLabelText('Attempt'), { target: { value: 'apply' } })
    expect(changed.mock.lastCall?.[0]).not.toHaveProperty('total_credit_limit_all_cards')
    expect(changed.mock.lastCall?.[0]).not.toHaveProperty('stated_income_range')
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
