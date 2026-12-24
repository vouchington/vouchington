import { toast } from 'sonner'
import { getSignedOutMessage, isSignedOutError } from '@/lib/api/signed-out-error'
import { toastSignedOut } from './toast-signed-out'

/** Shows the action's own message, or the way to sign in again when the session has ended. */
export function toastError(err: unknown, message: string): void {
  if (isSignedOutError(err)) toastSignedOut(getSignedOutMessage(err))
  else toast.error(message)
}
