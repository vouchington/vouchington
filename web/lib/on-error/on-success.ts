import type { ReactElement } from 'react'
import { toast } from 'sonner'

interface OnSuccessOptions {
  /** Names the toast, so an element action can dismiss it. */
  id?: string
  description?: string
  /** A button on the toast, or an element such as a link to where the result can be seen. */
  action?: { label: string; onClick: () => void } | ReactElement
}

export function onSuccess(message: string, options?: OnSuccessOptions): void {
  if (options?.description || options?.action) {
    toast.success(message, {
      id: options.id,
      description: options.description,
      action: options.action,
    })
    return
  }
  toast.success(message)
}
