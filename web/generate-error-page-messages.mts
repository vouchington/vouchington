import { join } from 'node:path'
import { readErrorPageMessages, renderErrorPageMessages } from './error-page-messages.mts'
import { writeGeneratedFile } from './write-generated-file.mts'

writeGeneratedFile(
  join(import.meta.dirname, 'lib/i18n/error-page-messages.generated.mts'),
  renderErrorPageMessages(readErrorPageMessages()),
)
