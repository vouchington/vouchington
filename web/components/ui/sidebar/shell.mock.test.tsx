import { fireEvent, render, screen, waitFor } from '@testing-library/react'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Sidebar, SidebarProvider, SidebarTrigger } from '@/components/ui/sidebar'

const pathnameMock = vi.hoisted(() => vi.fn<() => string>())

vi.mock<typeof import('next/navigation')>(import('next/navigation'), async importOriginal => ({
  ...(await importOriginal()),
  usePathname: pathnameMock,
}))

function setMobileViewport() {
  Object.defineProperty(window, 'matchMedia', {
    configurable: true,
    writable: true,
    value: (query: string) =>
      ({
        matches: true,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList,
  })
}

function SidebarTree() {
  return (
    <SidebarProvider>
      <SidebarTrigger />
      <Sidebar>
        <div>Sidebar item</div>
      </Sidebar>
    </SidebarProvider>
  )
}

describe('Sidebar mobile sheet navigation', () => {
  beforeEach(() => {
    pathnameMock.mockReturnValue('/posts')
    setMobileViewport()
  })

  it('closes the mobile sheet when the pathname changes', async () => {
    const { rerender } = render(<SidebarTree />)

    fireEvent.click(screen.getByRole('button', { name: 'Toggle Sidebar' }))
    await waitFor(() => {
      expect(screen.getAllByText('Sidebar item')).toHaveLength(1)
    })

    pathnameMock.mockReturnValue('/discussions')
    rerender(<SidebarTree />)

    await waitFor(() => {
      expect(screen.queryByText('Sidebar item')).toBeNull()
    })
  })
})
