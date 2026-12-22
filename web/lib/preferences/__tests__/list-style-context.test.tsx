import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, act } from '@testing-library/react'
import { ListStyleProvider } from '../list-style-context'
import { useListStyle } from '../use-list-style'

function ListStyleConsumer({
  onRender,
}: {
  onRender: (v: ReturnType<typeof useListStyle>) => void
}) {
  const value = useListStyle()
  onRender(value)
  return null
}

describe('ListStyleProvider', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('keeps the local card choice when a late compact event arrives', () => {
    let captured!: ReturnType<typeof useListStyle>
    render(
      <ListStyleProvider>
        <ListStyleConsumer onRender={v => (captured = v)} />
      </ListStyleProvider>,
    )
    localStorage.setItem('list-style', 'compact')
    act(() => captured.setListStyle('card'))
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'list-style', newValue: 'compact' }))
    })
    expect(captured.listStyle).toBe('card')
  })

  it('applies a valid list-style event after a local choice without writing back', () => {
    let captured!: ReturnType<typeof useListStyle>
    render(
      <ListStyleProvider>
        <ListStyleConsumer onRender={v => (captured = v)} />
      </ListStyleProvider>,
    )
    act(() => captured.setListStyle('card'))
    const write = vi.spyOn(localStorage, 'setItem')
    function receive(newValue: string) {
      localStorage.setItem('list-style', newValue)
      write.mockClear()
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: 'list-style', newValue }))
      })
      expect(write).not.toHaveBeenCalled()
    }
    receive('compact')
    expect(captured.listStyle).toBe('compact')
    receive('invalid')
    expect(captured.listStyle).toBe('compact')
    write.mockRestore()
  })

  it('initializes with default list style when localStorage is empty', () => {
    let captured: ReturnType<typeof useListStyle> | null = null
    render(
      <ListStyleProvider>
        <ListStyleConsumer onRender={v => (captured = v)} />
      </ListStyleProvider>,
    )
    expect(captured!.listStyle).toBe('card')
  })

  it('setListStyle updates state', () => {
    let captured: ReturnType<typeof useListStyle> | null = null
    render(
      <ListStyleProvider>
        <ListStyleConsumer onRender={v => (captured = v)} />
      </ListStyleProvider>,
    )
    act(() => captured!.setListStyle('compact'))
    expect(captured!.listStyle).toBe('compact')
  })

  it('setListStyle writes to localStorage', () => {
    let captured: ReturnType<typeof useListStyle> | null = null
    render(
      <ListStyleProvider>
        <ListStyleConsumer onRender={v => (captured = v)} />
      </ListStyleProvider>,
    )
    act(() => captured!.setListStyle('compact'))
    expect(localStorage.getItem('list-style')).toBe('compact')
  })

  it('syncs state from localStorage on mount', () => {
    localStorage.setItem('list-style', 'compact')
    let captured: ReturnType<typeof useListStyle> | null = null
    render(
      <ListStyleProvider>
        <ListStyleConsumer onRender={v => (captured = v)} />
      </ListStyleProvider>,
    )
    expect(captured!.listStyle).toBe('compact')
  })

  it('uses default when localStorage has invalid value', () => {
    localStorage.setItem('list-style', 'invalid')
    let captured: ReturnType<typeof useListStyle> | null = null
    render(
      <ListStyleProvider>
        <ListStyleConsumer onRender={v => (captured = v)} />
      </ListStyleProvider>,
    )
    expect(captured!.listStyle).toBe('card')
  })
})
