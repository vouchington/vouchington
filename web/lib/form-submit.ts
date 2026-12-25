import type { KeyboardEvent } from 'react'

/**
 * Submit the closest <form> when the user presses Cmd+Enter or Ctrl+Enter inside a
 * textarea. Both modifiers are accepted on all platforms. Plain Enter still inserts a newline.
 *
 * Uses requestSubmit() so the form's onSubmit handler and native HTML5 validation run.
 * requestSubmit() ignores a disabled submit button, so this checks the form's first submit
 * button itself, as the browser does for Enter in an input. A disabled one means the form is
 * incomplete or already sending.
 *
 * The shared <Textarea> component (web/components/ui/textarea.tsx) already wires
 * this handler by default (composed with any caller-provided onKeyDown), so direct
 * use is rarely needed. Plain inputs rely on native HTML form Enter submission via
 * a <Button type='submit'>.
 */
export function submitOnCmdEnter(event: KeyboardEvent<HTMLTextAreaElement>) {
  if (event.key !== 'Enter') return
  if (!(event.metaKey || event.ctrlKey)) return
  if (event.shiftKey || event.altKey) return
  if (event.nativeEvent.isComposing) return
  const form = event.currentTarget.form
  if (!form) return
  event.preventDefault()
  const defaultButton = [...form.elements].find(
    element =>
      (element instanceof HTMLButtonElement || element instanceof HTMLInputElement) &&
      element.type === 'submit',
  )
  if (defaultButton?.matches(':disabled')) return
  form.requestSubmit()
}
