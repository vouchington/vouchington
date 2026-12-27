export const dynamic = 'force-dynamic'

import { previewEmailUnsubscribe } from '@/lib/api/server/email-unsubscribe'
import { UnsubscribeForm } from './unsubscribe-form'
import { getTranslations } from '@/lib/i18n/get-translations'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'

export const generateMetadata = translatedNoIndexMetadata('shared.unsubscribeEmail.action')

export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>
}) {
  const [t, params] = await Promise.all([getTranslations(), searchParams])
  const token = typeof params.token === 'string' ? params.token : ''
  const category = await previewEmailUnsubscribe(token)
  return (
    <div className='flex max-w-xl flex-col gap-6'>
      <div className='space-y-2'>
        <h1 className='text-2xl font-semibold'>{t('shared.unsubscribeEmail.action')}</h1>
      </div>
      <UnsubscribeForm
        key={category}
        token={category ? token : ''}
        category={category}
      />
    </div>
  )
}
