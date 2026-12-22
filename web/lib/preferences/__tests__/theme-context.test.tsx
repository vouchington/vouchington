import { describe, it, expect, vi, beforeEach } from 'vitest'
import { render, act } from '@testing-library/react'
import { ThemeProvider } from '../theme-context'
import { useTheme } from '../use-theme'

const mockAddEventListener = vi.fn<VitestLooseMock>()
const mockRemoveEventListener = vi.fn<VitestLooseMock>()

function setupMatchMedia(matches = false) {
  Object.defineProperty(window, 'matchMedia', {
    writable: true,
    value: vi.fn<VitestLooseMock>().mockReturnValue({
      matches,
      addEventListener: mockAddEventListener,
      removeEventListener: mockRemoveEventListener,
    }),
  })
}

function ThemeConsumer({ onRender }: { onRender: (v: ReturnType<typeof useTheme>) => void }) {
  const value = useTheme()
  onRender(value)
  return null
}

describe('ThemeProvider', () => {
  beforeEach(() => {
    document.documentElement.className = ''
    localStorage.clear()
    setupMatchMedia(false)
    mockAddEventListener.mockClear()
    mockRemoveEventListener.mockClear()
  })

  it('keeps the local system choice when a late light event arrives', () => {
    let captured!: ReturnType<typeof useTheme>
    render(
      <ThemeProvider>
        <ThemeConsumer onRender={v => (captured = v)} />
      </ThemeProvider>,
    )
    localStorage.setItem('theme', 'light')
    act(() => captured.setTheme('system'))
    act(() => {
      window.dispatchEvent(new StorageEvent('storage', { key: 'theme', newValue: 'light' }))
    })
    expect(captured.theme).toBe('system')
  })

  it('applies a valid theme event after a local choice without writing back', () => {
    let captured!: ReturnType<typeof useTheme>
    render(
      <ThemeProvider>
        <ThemeConsumer onRender={v => (captured = v)} />
      </ThemeProvider>,
    )
    act(() => captured.setTheme('dark'))
    const write = vi.spyOn(localStorage, 'setItem')
    function receive(newValue: string) {
      localStorage.setItem('theme', newValue)
      write.mockClear()
      act(() => {
        window.dispatchEvent(new StorageEvent('storage', { key: 'theme', newValue }))
      })
      expect(write).not.toHaveBeenCalled()
    }
    receive('light')
    expect(captured.theme).toBe('light')
    receive('invalid')
    expect(captured.theme).toBe('light')
    write.mockRestore()
  })

  it('initializes with default theme when localStorage is empty', () => {
    let captured: ReturnType<typeof useTheme> | null = null
    render(
      <ThemeProvider>
        <ThemeConsumer onRender={v => (captured = v)} />
      </ThemeProvider>,
    )
    expect(captured!.theme).toBe('dark')
  })

  it.each(['light', 'dark', 'system'] as const)('publishes and stores a change to %s', theme => {
    localStorage.setItem('theme', theme === 'dark' ? 'light' : 'dark')
    let captured: ReturnType<typeof useTheme> | null = null
    render(
      <ThemeProvider>
        <ThemeConsumer onRender={v => (captured = v)} />
      </ThemeProvider>,
    )
    act(() => captured!.setTheme(theme))
    expect(captured!.theme).toBe(theme)
    expect(localStorage.getItem('theme')).toBe(theme)
  })

  it('registers prefers-color-scheme listener when theme is system', () => {
    localStorage.setItem('theme', 'system')
    render(
      <ThemeProvider>
        <ThemeConsumer onRender={() => {}} />
      </ThemeProvider>,
    )
    expect(mockAddEventListener).toHaveBeenCalledWith('change', expect.any(Function))
  })

  it('does not register prefers-color-scheme listener when theme is not system', () => {
    localStorage.setItem('theme', 'dark')
    render(
      <ThemeProvider>
        <ThemeConsumer onRender={() => {}} />
      </ThemeProvider>,
    )
    expect(mockAddEventListener).not.toHaveBeenCalled()
  })

  it('syncs state from localStorage on mount when value differs from default', () => {
    localStorage.setItem('theme', 'light')
    let captured: ReturnType<typeof useTheme> | null = null
    render(
      <ThemeProvider>
        <ThemeConsumer onRender={v => (captured = v)} />
      </ThemeProvider>,
    )
    expect(captured!.theme).toBe('light')
  })

  it('uses default when localStorage has invalid value', () => {
    localStorage.setItem('theme', 'invalid')
    let captured: ReturnType<typeof useTheme> | null = null
    render(
      <ThemeProvider>
        <ThemeConsumer onRender={v => (captured = v)} />
      </ThemeProvider>,
    )
    expect(captured!.theme).toBe('dark')
  })
})
