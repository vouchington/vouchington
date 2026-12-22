import { fireEvent, render, screen } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it } from 'vitest'
import { CreatePageForm } from './page-forms'

function Form() {
  const [title, setTitle] = useState('')
  const [slug, setSlug] = useState('')
  const [subtitle, setSubtitle] = useState('')
  return (
    <CreatePageForm
      loading={false}
      newTitle={title}
      newSlug={slug}
      newSubtitle={subtitle}
      onSubmit={event => event.preventDefault()}
      setNewTitle={setTitle}
      setNewSlug={setSlug}
      setNewSubtitle={setSubtitle}
    />
  )
}

const slugField = () => screen.getByRole('textbox', { name: 'Slug' })
const createButton = () => screen.getByRole('button', { name: 'Create landing page' })

describe('CreatePageForm', () => {
  it('stops each field at the length the server accepts', () => {
    render(<Form />)

    expect(screen.getByRole('textbox', { name: 'Title' })).toHaveAttribute('maxlength', '100')
    expect(slugField()).toHaveAttribute('maxlength', '100')
    expect(screen.getByRole('textbox', { name: 'Subtitle' })).toHaveAttribute('maxlength', '280')
  })

  it('says which characters a slug can have and marks a slug that breaks the rule', () => {
    render(<Form />)
    expect(slugField()).toHaveAccessibleDescription(
      'Use lowercase letters, numbers and hyphens only.',
    )

    fireEvent.change(slugField(), { target: { value: 'my page!' } })

    expect(slugField()).toBeInvalid()
    expect(createButton()).toBeDisabled()
  })

  it('accepts capitals and outer spaces, which the server cleans up', () => {
    render(<Form />)

    fireEvent.change(slugField(), { target: { value: ' My-Page-2 ' } })

    expect(slugField()).toBeValid()
    expect(createButton()).toBeEnabled()
  })
})
