import type { ComponentPropsWithoutRef } from 'react'
import type { Content } from '@radix-ui/react-dialog'

type InteractOutsideHandler = NonNullable<
  ComponentPropsWithoutRef<typeof Content>['onInteractOutside']
>

/** Lets people use a message, such as its sign-in link, without closing the dialog under it. */
export function keepOpenForToasts(
  onInteractOutside: InteractOutsideHandler | undefined,
): InteractOutsideHandler {
  return event => {
    if (event.target instanceof Element && event.target.closest('[data-sonner-toaster]')) {
      event.preventDefault()
    }
    onInteractOutside?.(event)
  }
}
