import { fireEvent, screen, waitFor } from '@testing-library/react'
import { useState } from 'react'
import { describe, expect, it, vi } from 'vitest'
import { navMockModule } from '@/test-helpers/next-navigation-mock'
import { asksThenStays, renderWithSiteLink, typeInto } from '@/test-helpers/unsaved-changes'
import { AddValuationForm } from '../point-valuations-manager/add-valuation-form'
import { AddCategoryForm } from '../spending-categories-manager/add-category-form'
import { EditOAuthAppForm } from '../oauth-apps-manager/edit-oauth-app-form'
import { RegisterOAuthAppForm } from '../oauth-apps-manager/register-oauth-app-form'
import type { OAuthApp } from '@/types/oauth-apps'

vi.mock(import('next/navigation'), () => navMockModule)
vi.mock(import('@/components/posts/topic-autocomplete'), () => ({
  TopicAutocomplete: () => <span />,
}))

const noop = () => undefined

// The managers hold these fields and clear them after a successful add.
function Valuation() {
  const [value, setValue] = useState('')
  const [note, setNote] = useState('')
  return (
    <AddValuationForm
      loading={false}
      newValuePerPoint={value}
      newCurrency='usd'
      newNote={note}
      newProgramId='program-1'
      newProgramLabel='Points'
      onAdd={() => {
        setValue('')
        setNote('')
      }}
      setNewValuePerPoint={setValue}
      setNewCurrency={noop}
      setNewNote={setNote}
      setNewProgramId={noop}
      setNewProgramLabel={noop}
    />
  )
}

function Category() {
  const [amount, setAmount] = useState('')
  const [note, setNote] = useState('')
  return (
    <AddCategoryForm
      loading={false}
      newAmount={amount}
      newCurrency='usd'
      newCategoryId='category-1'
      newCategoryLabel='Dining'
      newFrequency='monthly'
      newNote={note}
      onAdd={() => {
        setAmount('')
        setNote('')
      }}
      setNewAmount={setAmount}
      setNewCurrency={noop}
      setNewCategoryId={noop}
      setNewCategoryLabel={noop}
      setNewFrequency={noop}
      setNewNote={setNote}
    />
  )
}

describe('account forms with unsaved text', () => {
  it.each([
    { name: 'point valuation', form: <Valuation /> },
    { name: 'spending category', form: <Category /> },
  ])('asks about a new $name note until it is added', ({ form }) => {
    renderWithSiteLink(form)
    typeInto(/note/i, 'Travel')
    expect(asksThenStays()).toBe(true)
    typeInto(/note/i, '')
    expect(asksThenStays()).toBe(false)
    typeInto(/note/i, 'Travel')
    fireEvent.submit(document.querySelector('form')!)
    expect(asksThenStays()).toBe(false)
  })

  it('asks about a new OAuth app until it is cleared', () => {
    renderWithSiteLink(
      <RegisterOAuthAppForm
        isAdmin={false}
        isModerationStaff={false}
        scopeCatalog={{ scopes: [], audiences: [] } as never}
        onRegister={vi.fn<() => Promise<boolean>>()}
      />,
    )
    const uris = screen.getByRole('textbox', { name: /redirect/i })
    fireEvent.change(uris, { target: { value: 'https://example.com/cb' } })
    expect(asksThenStays()).toBe(true)
    fireEvent.change(uris, { target: { value: '' } })
    expect(asksThenStays()).toBe(false)
  })

  it('asks about an OAuth app edit until it matches the app', async () => {
    const onCancel = vi.fn<() => void>()
    renderWithSiteLink(
      <EditOAuthAppForm
        app={
          {
            id: 'app-1',
            client_name: 'App',
            redirect_uris: ['https://example.com/cb'],
            verified_at: null,
          } as unknown as OAuthApp
        }
        onCancel={onCancel}
        onSave={vi.fn<() => Promise<boolean>>().mockResolvedValue(true)}
      />,
    )
    const uris = screen.getByRole('textbox', { name: /redirect/i })
    expect(asksThenStays()).toBe(false)
    fireEvent.change(uris, { target: { value: 'https://example.com/new' } })
    expect(asksThenStays()).toBe(true)
    fireEvent.change(uris, { target: { value: 'https://example.com/cb' } })
    expect(asksThenStays()).toBe(false)
    fireEvent.change(uris, { target: { value: 'https://example.com/new' } })
    fireEvent.submit(document.querySelector('form')!)
    // A saved edit closes the form, which takes its guard with it.
    await waitFor(() => expect(onCancel).toHaveBeenCalled())
  })
})
