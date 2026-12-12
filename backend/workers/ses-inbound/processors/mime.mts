import { MailParser, type AddressObject, type HeaderValue } from 'mailparser'
import { Readable, Transform } from 'node:stream'
import { parseMessageIds } from './message-id-header.mts'
import { streamMailParts, type ParsedMimeAttachment } from './streamed-mail-parts.mts'

export const MAX_MIME_HEADER_BYTES = 1024 * 1024

type ParsedSesInboundEmail = {
  fromEmail: string
  fromName?: string
  subject: string
  bodyText: string
  emailMessageId: string | null
  inReplyTo: string[]
  references: string[]
  autoSubmitted?: string
  precedence?: string
  listId?: string
  listUnsubscribe?: string
  attachments?: ParsedMimeAttachment[]
  recipientEmails?: string[]
}

export class SesInboundTerminalError extends Error {}

export async function parseSesInboundMime(rawMime: Readable): Promise<ParsedSesInboundEmail> {
  const parser = new MailParser({
    skipHtmlToText: true,
    skipTextToHtml: true,
    skipImageLinks: true,
    maxHeadSize: MAX_MIME_HEADER_BYTES,
  } as ConstructorParameters<typeof MailParser>[0] & {
    maxHeadSize: number
  })
  let sender: AddressObject | undefined
  let subject = ''
  let messageId: string | null = null
  let references: string[] = []
  let inReplyTo: string[] = []
  let recipientEmails: string[] = []
  let autoSubmitted = ''
  let precedence = ''
  let listId = ''
  let listUnsubscribe = ''
  const parts = streamMailParts(parser)
  const headerLimiter = createMimeHeaderLimitStream()
  let sourceStreamError: unknown
  await new Promise<void>((resolve, reject) => {
    parser.once('headers', headers => {
      sender = asAddress(headers.get('from'))
      subject = headerString(headers.get('subject'))
      messageId = headerString(headers.get('message-id')).trim() || null
      autoSubmitted = headerString(headers.get('auto-submitted')).trim()
      precedence = headerString(headers.get('precedence')).trim()
      listId = headerString(headers.get('list-id')).trim()
      listUnsubscribe = headerString(headers.get('list-unsubscribe')).trim()
      recipientEmails = [
        ...new Set(
          ['to', 'delivered-to', 'x-original-to'].flatMap(header =>
            getHeaderAddresses(headers.get(header)).map(address => address.toLowerCase()),
          ),
        ),
      ]
    })
    parser.once('headerLines', lines => {
      for (const header of lines as Array<{ key: string; line: string }>) {
        if (header.key === 'references') {
          references = references.concat(
            parseMessageIds(header.line.slice(header.line.indexOf(':') + 1)),
          )
        } else if (header.key === 'in-reply-to') {
          inReplyTo = inReplyTo.concat(
            parseMessageIds(header.line.slice(header.line.indexOf(':') + 1)),
          )
        } else if (header.key === 'list-id') {
          listId = header.line.slice(header.line.indexOf(':') + 1).trim()
        } else if (header.key === 'list-unsubscribe') {
          listUnsubscribe = header.line.slice(header.line.indexOf(':') + 1).trim()
        }
      }
    })
    parser.once('error', error => {
      rawMime.destroy()
      headerLimiter.destroy()
      reject(error instanceof Error ? error : new Error('Mail parser failed', { cause: error }))
    })
    parser.once('end', resolve)
    rawMime.once('error', error => {
      sourceStreamError = error
      headerLimiter.destroy(error)
    })
    headerLimiter.once('error', error => parser.destroy(error))
    rawMime.pipe(headerLimiter).pipe(parser)
  }).catch((err: unknown) => {
    if (err === sourceStreamError) throw err
    throw new SesInboundTerminalError('Raw SES object is not valid MIME', { cause: err })
  })

  const from = sender?.value[0]
  if (!from?.address?.trim()) {
    throw new SesInboundTerminalError('Inbound support email has no sender address')
  }
  const normalizedSubject = subject.trim() || '(No subject)'
  const fromName = from.name?.trim()
  return {
    fromEmail: from.address.trim(),
    ...(fromName ? { fromName } : {}),
    subject: normalizedSubject,
    bodyText: parts.getBodyText() || normalizedSubject,
    emailMessageId: messageId,
    inReplyTo: [...new Set(inReplyTo)],
    references: [...new Set(references)],
    ...(autoSubmitted ? { autoSubmitted } : {}),
    ...(precedence ? { precedence } : {}),
    ...(listId ? { listId } : {}),
    ...(listUnsubscribe ? { listUnsubscribe } : {}),
    attachments: parts.getAttachments(),
    recipientEmails,
  }
}

class MimeHeaderLimitError extends Error {
  readonly code = 'EMAXLEN'
}

function createMimeHeaderLimitStream(): Transform {
  let headerBytes = 0
  let rollingBytes = 0
  let complete = false
  return new Transform({
    transform(chunk: Buffer, _encoding, callback) {
      if (!complete) {
        for (const byte of chunk) {
          headerBytes += 1
          if (headerBytes > MAX_MIME_HEADER_BYTES) {
            callback(new MimeHeaderLimitError('Max header size for a MIME node exceeded'))
            return
          }
          rollingBytes = ((rollingBytes << 8) | byte) >>> 0
          if (rollingBytes === 0x0d0a0d0a || (rollingBytes & 0xffff) === 0x0a0a) {
            complete = true
            break
          }
        }
      }
      callback(null, chunk)
    },
  })
}

function headerString(value: HeaderValue | undefined): string {
  if (typeof value === 'string') return value
  if (Array.isArray(value) && value.every(item => typeof item === 'string')) return value.join(',')
  return ''
}

function asAddress(value: HeaderValue | undefined): AddressObject | undefined {
  return value && typeof value === 'object' && 'value' in value && Array.isArray(value.value)
    ? (value as AddressObject)
    : undefined
}

function getHeaderAddresses(value: HeaderValue | undefined): string[] {
  const address = asAddress(value)
  return address?.value.flatMap(item => (item.address?.trim() ? [item.address.trim()] : [])) ?? []
}
