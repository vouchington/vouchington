import type { CopyrightEmailIntake } from '@/lib/api/client/copyright-email-intakes'
import { CopyrightEmailOriginalDownload } from './copyright-email-original-download'
import { CopyrightEmailParsedEmail } from './copyright-email-parsed-email'
import { CopyrightEmailRecommendation } from './copyright-email-recommendation'
import { CopyrightEmailSesVerdicts } from './copyright-email-ses-verdicts'
import { availableOriginalUrl } from './copyright-email-ses-verdicts-model'

export function CopyrightEmailReviewEvidence({ detail }: { detail: CopyrightEmailIntake }) {
  return (
    <>
      <h3 className='font-medium'>Raw email metadata</h3>
      <dl className='rounded border p-3 text-sm'>
        <dt>MIME type</dt>
        <dd>{detail.raw_email.mime_type}</dd>
        <dt>Size in bytes</dt>
        <dd>{detail.raw_email.byte_size}</dd>
        <dt>SHA-256</dt>
        <dd className='break-all font-mono text-xs'>{detail.raw_email.sha256}</dd>
      </dl>
      <CopyrightEmailSesVerdicts verdicts={detail.ses_verdicts} />
      <CopyrightEmailOriginalDownload
        downloadUrl={detail.raw_email.download_url}
        virus={detail.ses_verdicts.virus}
      />
      <CopyrightEmailParsedEmail
        parsedEmail={detail.parsed_email}
        parserError={detail.parser_error}
        originalAvailable={
          availableOriginalUrl(detail.raw_email.download_url, detail.ses_verdicts.virus) !== null
        }
      />
      <CopyrightEmailRecommendation recommendation={detail.recommendation} />
    </>
  )
}
