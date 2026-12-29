const UNTYPED_INPUTS = new Set(['button', 'checkbox', 'hidden', 'radio', 'reset', 'submit'])

/** True while a text field holds something other than its default value. */
export function hasEditedText(form: HTMLFormElement) {
  return Array.from(form.elements).some(
    field =>
      (field instanceof HTMLTextAreaElement ||
        (field instanceof HTMLInputElement && !UNTYPED_INPUTS.has(field.type))) &&
      field.value !== field.defaultValue,
  )
}
