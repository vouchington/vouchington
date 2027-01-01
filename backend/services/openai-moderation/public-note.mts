import createError from 'http-errors'
import { checkContentModeration } from './message-safety.mts'
import { createOpenAIModeration } from './request.mts'

/** Check a share or vouch note before starting the write transaction. */
export async function moderatePublicNote(note: string): Promise<void> {
  await checkContentModeration(note, {
    createTextModeration: async texts => {
      const results = await createOpenAIModeration(texts, undefined, { apiSafetyCheck: true })
      if (results.length !== 1) throw createError(503, 'Could not check your note. Try again.')
      return results
    },
  })
}
