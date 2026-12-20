import { write } from '@data-stores/psql'

export async function storedEvalKey(id: string) {
  return (
    await write<{ ciphertext: Buffer; kek_id: string }>(
      '/* testPersonalKey */ SELECT ciphertext,kek_id FROM eval_provider_keys WHERE id=$1',
      [id],
    )
  ).rows[0]!
}

// The list returns metadata only. No provider credential is needed for this row.
export async function insertTestEvalKeyMetadata(userId: string) {
  await write(
    `/* insertTestEvalKeyMetadata */
 INSERT INTO eval_provider_keys(user_id,provider,ciphertext,kek_id,last_four)
 VALUES ($1,'openai',$2,'fixture','test')`,
    [userId, Buffer.alloc(48)],
  )
}
