import type { Translator } from '@ts-shared/ui-messages'
import onError from '@/lib/on-error'
import { EVAL_ERROR_MESSAGE_KEYS } from '@/lib/i18n/code-labels/eval-run'
import { EvalValidationError } from '@/lib/api/client/evals'

/** Says what went wrong in the reader's language, by the server's code where it sends one. */
export function reportEvalError(err: unknown, t: Translator) {
  const code = err instanceof Error && 'code' in err ? err.code : null
  const key = EVAL_ERROR_MESSAGE_KEYS.get(code)
  if (key) {
    const message = t(key)
    onError(err, { fallback: message, displayMessageByCode: { [String(code)]: message } })
    return
  }
  if (err instanceof EvalValidationError) {
    const message = err.key ? t(err.key) : err.message
    onError(err, { fallback: message, skipSentry: true })
    return
  }
  onError(err, { fallback: t('evals.retry') })
}
