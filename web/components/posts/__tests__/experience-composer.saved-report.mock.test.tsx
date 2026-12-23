import { render, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { ExperienceComposer } from '../experience-composer'

vi.mock(
  import('../topic-autocomplete'),
  async importOriginal =>
    ({
      ...(await importOriginal()),
      TopicAutocomplete: () => <div />,
    }) as typeof import('../topic-autocomplete'),
)

describe('editing a saved experience report', () => {
  it('asks for the attempt, outcome and date when the saved report has none', () => {
    const saved = {
      topic_ids: ['card'],
      topic_name: 'Card',
      topic_template_key: 'credit_card',
      result: 'approved',
    }
    render(
      <ExperienceComposer
        templateKey='credit_card'
        onTemplateChange={() => {}}
        data={saved}
        onChange={() => {}}
        savedExperience={{ experience_template_key: 'credit_card', structured_data: saved }}
        saveToProfile={false}
        onSaveToProfileChange={() => {}}
        disabled={false}
        errors={{}}
        clearErrors={() => {}}
      />,
    )
    expect(screen.getByLabelText('Attempt')).toBeRequired()
    expect(screen.getByLabelText('Outcome')).toBeRequired()
    expect(screen.getByLabelText('Date')).toBeRequired()
  })
})
