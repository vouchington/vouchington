'use client'

import * as React from 'react'
import * as MenubarPrimitive from '@radix-ui/react-menubar'

import { cn } from '@/lib/utils'

function MenubarMenu({ ...props }: React.ComponentProps<typeof MenubarPrimitive.Menu>) {
  return <MenubarPrimitive.Menu {...props} />
}

function Menubar({
  className,
  ref,
  ...props
}: React.ComponentPropsWithoutRef<typeof MenubarPrimitive.Root> & {
  ref?: React.Ref<React.ComponentRef<typeof MenubarPrimitive.Root>>
}) {
  return (
    <MenubarPrimitive.Root
      ref={ref}
      data-pw='menubar'
      className={cn(
        'flex h-9 items-center gap-1 rounded-md border bg-background p-1 shadow-sm',
        className,
      )}
      {...props}
    />
  )
}

function MenubarTrigger({
  className,
  ref,
  ...props
}: React.ComponentPropsWithoutRef<typeof MenubarPrimitive.Trigger> & {
  ref?: React.Ref<React.ComponentRef<typeof MenubarPrimitive.Trigger>>
}) {
  return (
    <MenubarPrimitive.Trigger
      ref={ref}
      data-pw='menubar-trigger'
      className={cn(
        'flex cursor-default select-none items-center rounded-sm px-3 py-1 text-sm font-medium outline-none focus:bg-accent focus:text-accent-foreground data-[state=open]:bg-accent data-[state=open]:text-accent-foreground',
        className,
      )}
      {...props}
    />
  )
}

function MenubarContent({
  className,
  align = 'start',
  alignOffset = -4,
  sideOffset = 8,
  ref,
  ...props
}: React.ComponentPropsWithoutRef<typeof MenubarPrimitive.Content> & {
  ref?: React.Ref<React.ComponentRef<typeof MenubarPrimitive.Content>>
}) {
  return (
    <MenubarPrimitive.Portal>
      <MenubarPrimitive.Content
        ref={ref}
        align={align}
        alignOffset={alignOffset}
        sideOffset={sideOffset}
        className={cn(
          'z-50 max-h-[var(--radix-menubar-content-available-height)] max-w-[calc(100vw-1rem)] min-w-[12rem] origin-[var(--radix-menubar-content-transform-origin)] overflow-y-auto overflow-x-hidden rounded-md border bg-popover p-1 text-popover-foreground shadow-md data-[state=open]:animate-in data-[state=closed]:fade-out-0 data-[state=open]:fade-in-0 data-[state=closed]:zoom-out-95 data-[state=open]:zoom-in-95 data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2',
          className,
        )}
        {...props}
      />
    </MenubarPrimitive.Portal>
  )
}

function MenubarItem({
  className,
  inset,
  ref,
  ...props
}: React.ComponentPropsWithoutRef<typeof MenubarPrimitive.Item> & {
  inset?: boolean
  ref?: React.Ref<React.ComponentRef<typeof MenubarPrimitive.Item>>
}) {
  return (
    <MenubarPrimitive.Item
      ref={ref}
      className={cn(
        'relative flex cursor-default select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none focus:bg-accent focus:text-accent-foreground data-[disabled]:pointer-events-none data-[disabled]:opacity-50',
        inset && 'pl-8',
        className,
      )}
      {...props}
    />
  )
}

/**
 * A top-level item without a dropdown, such as a link. MenubarTrigger cancels Enter and Space to
 * open its dropdown, so a link in it cannot be followed from the keyboard.
 */
function MenubarAction(
  props: Omit<
    React.ComponentPropsWithoutRef<typeof MenubarTrigger>,
    'aria-controls' | 'aria-expanded' | 'aria-haspopup' | 'onKeyDownCapture'
  >,
) {
  return (
    // ast-grep-ignore: web-no-menubar-menu-without-content -- MenubarAction is the replacement the rule names
    <MenubarMenu>
      <MenubarTrigger
        {...props}
        // There is no dropdown to describe.
        aria-controls={undefined}
        aria-haspopup={undefined}
        aria-expanded={undefined}
        onKeyDownCapture={event => {
          if (!['Enter', ' ', 'ArrowDown'].includes(event.key)) return
          event.stopPropagation()
          // The browser follows a link on Enter, but not on Space.
          if (event.key !== ' ') return
          event.preventDefault()
          event.currentTarget.click()
        }}
      />
    </MenubarMenu>
  )
}

export { Menubar, MenubarMenu, MenubarTrigger, MenubarAction, MenubarContent, MenubarItem }
