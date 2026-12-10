import { createHash } from 'node:crypto'
import { upsertMediaTypes } from '@services/urls/media-types'
import { beginTransaction, type TransactionQuery } from '@data-stores/psql'
import assert from 'http-assert'
import sql from 'sql-template-strings'
import type { CopyrightEmailSesVerdicts } from './email-ses-verdicts.mts'
import { upsertCopyrightStorageObjectId } from './storage-objects.mts'

export type CopyrightEmailAttachmentInput = {
  filename: string | null
  contentId: string | null
  mimeType: string
  byteSize: number
  sha256: Buffer
}

export type CopyrightEmailIntake = {
  id: string
  amazon_ses_message_id: string
  received_at: Date
  raw_storage_key: string
  raw_storage_object_id: string | null
  raw_sha256: Buffer
  raw_media_type_id: string
  raw_mime_type: string
  raw_byte_size: number
}

export type CopyrightEmailIntakeForAgent = CopyrightEmailIntake & {
  senderEmail: string
  senderName: string | null
  subject: string
  bodyText: string
  attachments: CopyrightEmailAttachmentInput[]
}

/** A replay of an erased intake is complete, but cannot recreate private evidence or staff work. */
export class ErasedCopyrightEmailIntakeReplay extends Error {}

export async function createCopyrightEmailIntake(input: {
  sesMessageId: string
  receivedAt: Date
  rawStorageKey: string
  rawSha256: Buffer
  rawMimeType: string
  rawByteSize: number
  sesVerdicts: CopyrightEmailSesVerdicts
  preserveRawEvidence?: () => Promise<string>
}): Promise<{ intake: CopyrightEmailIntake; isNew: boolean }> {
  assert(input.rawSha256.length === 32, 422, 'Raw email SHA-256 must be 32 bytes')
  assert(
    Number.isSafeInteger(input.rawByteSize) && input.rawByteSize >= 0,
    422,
    'Invalid raw email size',
  )
  await using transaction = await beginTransaction()
  const storageKeySha256 = createHash('sha256').update(input.rawStorageKey).digest()
  const existing = await readCopyrightEmailReplay(transaction, input.sesMessageId)
  if (existing) {
    const intake = checkCopyrightEmailReplay(existing, input, storageKeySha256)
    await transaction.commit()
    return { intake, isNew: false }
  }
  const rawMediaTypeId = await upsertMediaTypes(input.rawMimeType, { query: transaction })
  const rawStorageObjectId = await upsertCopyrightStorageObjectId(input.rawStorageKey, transaction)
  const { sesVerdicts } = input
  const { rows } = await transaction<CopyrightEmailIntake>(sql`/* createCopyrightEmailIntake */
    INSERT INTO copyright_notice_email_intakes (
      amazon_ses_message_id, received_at, raw_storage_object_id, raw_sha256, raw_media_type_id,
      raw_byte_size, raw_storage_key_sha256, spf_verdict, dkim_verdict, dmarc_verdict, spam_verdict,
      virus_verdict
    ) VALUES (
      ${input.sesMessageId}, ${input.receivedAt}, ${rawStorageObjectId}, ${input.rawSha256},
      ${rawMediaTypeId}, ${input.rawByteSize}, ${storageKeySha256},
      ${sesVerdicts.spf}, ${sesVerdicts.dkim}, ${sesVerdicts.dmarc}, ${sesVerdicts.spam}, ${sesVerdicts.virus}
    )
    ON CONFLICT (amazon_ses_message_id) DO NOTHING
    RETURNING id, amazon_ses_message_id, received_at, raw_storage_object_id, raw_sha256,
      raw_media_type_id, raw_byte_size, ${input.rawStorageKey}::text AS raw_storage_key,
      (SELECT mime_type FROM media_types WHERE id = ${rawMediaTypeId}) AS raw_mime_type
  `)
  const admitted = rows[0]
  if (!admitted) {
    const replay = await readCopyrightEmailReplay(transaction, input.sesMessageId)
    assert(replay, 500, 'Copyright email intake conflict has no stored identity')
    return { intake: checkCopyrightEmailReplay(replay, input, storageKeySha256), isNew: false }
  }
  if (input.preserveRawEvidence) {
    const copiedKey = await input.preserveRawEvidence()
    assert(
      copiedKey === input.rawStorageKey,
      500,
      'Copyright evidence copy returned a different key',
    )
  }
  await transaction.commit()
  return { intake: admitted, isNew: true }
}

type CopyrightEmailReplay = CopyrightEmailIntake & {
  erased_at: Date | null
  raw_storage_key_sha256: Buffer
}

async function readCopyrightEmailReplay(transaction: TransactionQuery, sesMessageId: string) {
  const { rows } = await transaction<CopyrightEmailReplay>(sql`/* readCopyrightEmailReplay */
    SELECT intake.id, intake.amazon_ses_message_id, intake.received_at,
      object.storage_key AS raw_storage_key, intake.raw_storage_object_id,
      intake.raw_sha256, intake.raw_media_type_id, intake.raw_byte_size,
      intake.raw_storage_key_sha256, intake.erased_at,
      (SELECT mime_type FROM media_types WHERE id = intake.raw_media_type_id) AS raw_mime_type
    FROM copyright_notice_email_intakes intake
    LEFT JOIN copyright_notice_storage_objects object ON object.id = intake.raw_storage_object_id
    WHERE intake.amazon_ses_message_id = ${sesMessageId}`)
  return rows[0]
}

function checkCopyrightEmailReplay(
  replay: CopyrightEmailReplay,
  input: { rawSha256: Buffer; rawByteSize: number; rawStorageKey: string },
  storageKeySha256: Buffer,
): CopyrightEmailIntake {
  const { erased_at, raw_storage_key_sha256, ...intake } = replay
  if (erased_at || intake.raw_storage_object_id === null) {
    throw new ErasedCopyrightEmailIntakeReplay()
  }
  assert(
    replay.raw_sha256.equals(input.rawSha256) &&
      raw_storage_key_sha256.equals(storageKeySha256) &&
      replay.raw_byte_size === input.rawByteSize &&
      replay.raw_storage_key === input.rawStorageKey,
    409,
    'SES message ID was reused for different copyright evidence',
  )
  return intake
}

export function copyrightEmailIntakePurpose(sesMessageId: string): string {
  return `copyright-email-intake:${sesMessageId}`
}
