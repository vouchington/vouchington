import { randomUUID } from 'node:crypto'
import { encryptSecret } from '@modules/token-secrets'
import { territorialLabels } from '../services/copyright-notices/territorial-labels.mts'

export function testTerritorialReceiptFields(jurisdiction: 'eu_dsa' | 'uk') {
  const key = randomUUID()
  const purpose = `${territorialLabels(jurisdiction).noticePurpose}:${key}`
  return {
    key,
    grounds: encryptSecret('grounds', `${purpose}:grounds`),
    email:
      jurisdiction === 'eu_dsa'
        ? encryptSecret('notifier@example.test', `${purpose}:notifier_email`)
        : null,
  }
}
