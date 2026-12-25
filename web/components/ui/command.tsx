'use client'
import * as React from 'react'
import { useComposedRefs } from '@radix-ui/react-compose-refs'
import type { DialogProps } from '@radix-ui/react-dialog'
import { Command as CommandPrimitive } from 'cmdk'
import { Search } from 'lucide-react'

import { useTranslations } from '@/lib/i18n/use-translations'
import { cn } from '@/lib/utils'
import { CommandListContext, useHighlightedItemId } from '@/components/ui/command-list-state'
import { Dialog, DialogContent, DialogTitle, DialogDescription } from '@/components/ui/dialog'

function Command({
  className,
  ref,
  ...props
}: React.ComponentPropsWithoutRef<typeof CommandPrimitive> & {
  ref?: React.Ref<React.ComponentRef<typeof CommandPrimitive>>
}) {
  const [list, setList] = React.useState<HTMLElement | null>(null)
  const registration = React.useMemo(() => ({ list, setList }), [list])

  return (
    <CommandListContext.Provider value={registration}>
      <CommandPrimitive
        ref={ref}
        className={cn(
          'flex h-full w-full flex-col overflow-hidden rounded-md bg-popover text-popover-foreground',
          className,
        )}
        {...props}
      />
    </CommandListContext.Provider>
  )
}

function CommandDialog({ children, ...props }: DialogProps) {
  const t = useTranslations()
  return (
    <Dialog {...props}>
      <DialogContent className='overflow-hidden p-0'>
        <DialogTitle className='sr-only'>
          {t('extracted.intents.productSearch.search_49c266ba')}
        </DialogTitle>
        <DialogDescription className='sr-only'>{t('shared.commandDialog.scope')}</DialogDescription>
        <Command
          shouldFilter={false}
          className='[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground [&_[cmdk-group]:not([hidden])_~[cmdk-group]]:pt-0 [&_[cmdk-group]]:px-2 [&_[data-cmdk-input-wrapper]_svg]:h-5 [&_[data-cmdk-input-wrapper]_svg]:w-5 [&_[cmdk-input]]:h-12 [&_[cmdk-item]]:px-2 [&_[cmdk-item]]:py-3 [&_[cmdk-item]_svg]:h-5 [&_[cmdk-item]_svg]:w-5'
        >
          {children}
        </Command>
      </DialogContent>
    </Dialog>
  )
}

function CommandList({
  className,
  ref,
  ...props
}: React.ComponentPropsWithoutRef<typeof CommandPrimitive.List> & {
  ref?: React.Ref<React.ComponentRef<typeof CommandPrimitive.List>>
}) {
  const registration = React.useContext(CommandListContext)
  const listRef = useComposedRefs(ref, registration?.setList)

  return (
    <CommandPrimitive.List
      ref={listRef}
      className={cn('max-h-[300px] overflow-y-auto overflow-x-hidden', className)}
      {...props}
    />
  )
}

function CommandEmpty({
  ref,
  ...props
}: React.ComponentPropsWithoutRef<typeof CommandPrimitive.Empty> & {
  ref?: React.Ref<React.ComponentRef<typeof CommandPrimitive.Empty>>
}) {
  return (
    <CommandPrimitive.Empty
      ref={ref}
      className='py-6 text-center text-sm'
      {...props}
    />
  )
}

function CommandGroup({
  className,
  ref,
  ...props
}: React.ComponentPropsWithoutRef<typeof CommandPrimitive.Group> & {
  ref?: React.Ref<React.ComponentRef<typeof CommandPrimitive.Group>>
}) {
  return (
    <CommandPrimitive.Group
      ref={ref}
      className={cn(
        'overflow-hidden p-1 text-foreground [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1.5 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-muted-foreground',
        className,
      )}
      {...props}
    />
  )
}

function CommandItem({
  className,
  ref,
  ...props
}: React.ComponentPropsWithoutRef<typeof CommandPrimitive.Item> & {
  ref?: React.Ref<React.ComponentRef<typeof CommandPrimitive.Item>>
}) {
  return (
    <CommandPrimitive.Item
      ref={ref}
      className={cn(
        'relative flex min-h-11 cursor-default gap-2 select-none items-center rounded-sm px-2 py-1.5 text-sm outline-none data-[disabled=true]:pointer-events-none data-[selected=true]:bg-accent data-[selected=true]:text-accent-foreground data-[disabled=true]:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0',
        className,
      )}
      {...props}
    />
  )
}

// cmdk always reports the list as open, and reports no highlighted item until a key is pressed.
// `asChild` lets the child's attributes replace cmdk's, so they follow the list that is mounted.
const CommandInput = React.forwardRef<
  React.ComponentRef<typeof CommandPrimitive.Input>,
  Omit<React.ComponentPropsWithoutRef<typeof CommandPrimitive.Input>, 'asChild' | 'children'>
>(function CommandInput({ className, ...props }, ref) {
  const list = React.useContext(CommandListContext)?.list ?? null
  const highlightedItemId = useHighlightedItemId(list)

  return (
    <div
      className='flex items-center border-b px-3'
      data-cmdk-input-wrapper=''
    >
      <Search className='mr-2 h-4 w-4 shrink-0 opacity-50' />
      <CommandPrimitive.Input
        ref={ref}
        asChild
        className={cn(
          'flex h-11 w-full rounded-md bg-transparent py-3 text-base outline-none placeholder:text-muted-foreground disabled:cursor-not-allowed disabled:opacity-50 md:text-sm',
          className,
        )}
        {...props}
      >
        <input
          role='combobox'
          aria-expanded={list !== null}
          aria-controls={list?.id}
          aria-activedescendant={highlightedItemId}
        />
      </CommandPrimitive.Input>
    </div>
  )
})

export {
  Command,
  CommandDialog,
  CommandInput,
  CommandList,
  CommandEmpty,
  CommandGroup,
  CommandItem,
}
