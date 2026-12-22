import { act, fireEvent, render, screen } from '@testing-library/react'
import { createPortal } from 'react-dom'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { Command, CommandInput, CommandItem, CommandList } from '@/components/ui/command'

function Picker({ open }: { open: boolean }) {
  return (
    <Command shouldFilter={false}>
      <CommandInput aria-label='Topic' />
      {open &&
        createPortal(
          <CommandList>
            <CommandItem value='alpha'>Alpha</CommandItem>
            <CommandItem value='beta'>Beta</CommandItem>
          </CommandList>,
          document.body,
        )}
    </Command>
  )
}

// The highlighted item is reported by a MutationObserver, which runs in a microtask.
const flushObservers = () => act(async () => {})

function expectClosed(input: HTMLElement) {
  expect(input).toHaveAttribute('aria-expanded', 'false')
  expect(input).not.toHaveAttribute('aria-controls')
  expect(input).not.toHaveAttribute('aria-activedescendant')
}

function expectOpenOn(input: HTMLElement, option: string) {
  expect(input).toHaveAttribute('aria-expanded', 'true')
  expect(input).toHaveAttribute('aria-controls', screen.getByRole('listbox').id)
  expect(input).toHaveAttribute(
    'aria-activedescendant',
    screen.getByRole('option', { name: option }).id,
  )
}

describe('CommandInput', () => {
  beforeAll(() => {
    Element.prototype.scrollIntoView ??= vi.fn<() => void>()
  })

  it('reports the list and the highlighted item only while the list is open', async () => {
    const { rerender } = render(<Picker open={false} />)
    const input = screen.getByRole('combobox')
    expectClosed(input)

    rerender(<Picker open />)
    await flushObservers()
    expectOpenOn(input, 'Alpha')

    fireEvent.keyDown(input, { key: 'ArrowDown' })
    await flushObservers()
    expectOpenOn(input, 'Beta')

    rerender(<Picker open={false} />)
    await flushObservers()
    expectClosed(input)

    rerender(<Picker open />)
    await flushObservers()
    expect(input).toHaveAttribute('aria-expanded', 'true')
  })
})
