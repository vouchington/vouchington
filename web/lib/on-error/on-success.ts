import { toast } from 'sonner'

interface OnSuccessOptions {
  description?: string
  /** A button on the toast, such as a link to where the result can be seen. */
  action?: { label: string; onClick: () => void }
}

export function onSuccess(message: string, options?: OnSuccessOptions): void {
  if (options?.description || options?.action) {
    toast.success(message, { description: options.description, action: options.action })
    return
  }
  toast.success(message)
}
