import {
  enqueueCopyrightStaydownUploadMatch,
  recordCopyrightStaydownExactMatch,
} from '@services/copyright-notices/staydown-matches'
import { enqueueCreateImageModeration } from '@queues/openai-moderation/enqueues'

export const processImageCreated = async ({ id }: { id: string }): Promise<void> => {
  void enqueueCreateImageModeration(id)
  await recordCopyrightStaydownExactMatch({ imageId: id })
  await enqueueCopyrightStaydownUploadMatch(id)
}
