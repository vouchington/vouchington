import { fireEvent, render, screen } from '@testing-library/react'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { EntityAutocomplete } from '@/components/shared/entity-autocomplete'

function renderPicker() {
  render(
    <EntityAutocomplete<string>
      search={() => Promise.resolve([])}
      results={['Alpha', 'Beta']}
      getKey={item => item}
      renderItem={item => item}
      onSelect={() => {}}
      placeholder='Search'
      ariaLabel='Topic'
      emptyText='No matches'
    />,
  )
  return screen.getByRole('combobox')
}

function expectClosed(input: HTMLElement) {
  expect(input).toHaveAttribute('aria-expanded', 'false')
  expect(input).not.toHaveAttribute('aria-controls')
  expect(input).not.toHaveAttribute('aria-activedescendant')
}

describe('CommandInput', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView ??= vi.fn<() => void>()
  })

  it('reports the list and the highlighted match while the list is open', async () => {
    const input = renderPicker()
    expectClosed(input)

    fireEvent.change(input, { target: { value: 'a' } })
    const first = await screen.findByRole('option', { name: 'Alpha' })
    expect(input).toHaveAttribute('aria-expanded', 'true')
    expect(input).toHaveAttribute('aria-controls', screen.getByRole('listbox').id)
    await vi.waitFor(() => expect(input).toHaveAttribute('aria-activedescendant', first.id))

    fireEvent.keyDown(input, { key: 'ArrowDown' })
    await vi.waitFor(() =>
      expect(input).toHaveAttribute(
        'aria-activedescendant',
        screen.getByRole('option', { name: 'Beta' }).id,
      ),
    )

    fireEvent.keyDown(input, { key: 'Escape' })
    await vi.waitFor(() => expect(screen.queryByRole('listbox')).toBeNull())
    expectClosed(input)

    fireEvent.change(input, { target: { value: 'ab' } })
    await screen.findByRole('option', { name: 'Alpha' })
    expect(input).toHaveAttribute('aria-expanded', 'true')
  })
})
