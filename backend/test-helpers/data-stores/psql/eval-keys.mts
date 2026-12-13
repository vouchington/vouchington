import { write } from '@data-stores/psql'

export async function storedEvalKey(id: string) {
  return (
    await write<{ ciphertext: Buffer; kek_id: string }>(
      '/* testPersonalKey */ SELECT ciphertext,kek_id FROM eval_provider_keys WHERE id=$1',
      [id],
    )
  ).rows[0]!
}
