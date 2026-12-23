import type { ReactNode } from 'react'
import { vi } from 'vitest'

vi.mock(
  import('@/components/ui/popover'),
  () =>
    ({
      Popover: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      PopoverTrigger: ({ children }: { children: ReactNode; asChild?: boolean }) => (
        <div>{children}</div>
      ),
      PopoverContent: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    }) as unknown as typeof import('@/components/ui/popover'),
)

vi.mock(
  import('@/components/ui/tooltip'),
  () =>
    ({
      TooltipProvider: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      Tooltip: ({ children }: { children: ReactNode }) => <div>{children}</div>,
      TooltipTrigger: ({ children }: { children: ReactNode; asChild?: boolean }) => (
        <div>{children}</div>
      ),
      TooltipContent: () => null,
    }) as unknown as typeof import('@/components/ui/tooltip'),
)

vi.mock(
  import('@/components/ui/scroll-area'),
  () =>
    ({
      ScrollArea: ({ children }: { children: ReactNode }) => <div>{children}</div>,
    }) as unknown as typeof import('@/components/ui/scroll-area'),
)
