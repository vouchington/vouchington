import { useState } from 'react'
import { fireEvent, screen } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'
import { makeTopic } from '@/test-helpers/api-responses/topics'
import { BasicInfoSection } from '../basic-info-section'

vi.mock(import('next/navigation'), () => navMockModule)

// Stands in for the page, which replaces its topic with the saved one.
function Page() {
  const [topic, setTopic] = useState(makeTopic({ name: 'Cards', markdown: 'Old' }))
  return (
    <BasicInfoSection
      basicSaving={false}
      topic={topic}
      onBasicSubmit={event => {
        event.preventDefault()
        const data = new FormData(event.currentTarget)
        setTopic({ ...topic, markdown: data.get('markdown') as string })
      }}
    />
  )
}

describe('BasicInfoSection with unsaved text', () => {
  it('asks until the text matches the saved topic', () => {
    renderWithSiteLink(<Page />)
    expect(asksThenStays()).toBe(false)
    typeInto('Markdown', 'New')
    expect(asksThenStays()).toBe(true)
    typeInto('Markdown', 'Old')
    expect(asksThenStays()).toBe(false)
    typeInto('Markdown', 'Old ')
    expect(asksThenStays()).toBe(true)
    typeInto('Markdown', 'New')
    fireEvent.click(screen.getByRole('button', { name: 'Save Basic Info' }))
    expect(asksThenStays()).toBe(false)
  })
})
