export const dynamic = 'force-dynamic'

import { UnsubscribeForm } from './unsubscribe-form'
import { getTranslations } from '@/lib/i18n/get-translations'
import { translatedNoIndexMetadata } from '@/lib/seo/translated-metadata'

export const generateMetadata = translatedNoIndexMetadata('shared.unsubscribeEmail.action')

export default async function UnsubscribePage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string }>
}) {
  const [t, { token = '' }] = await Promise.all([getTranslations(), searchParams])
  return (
    <div className='flex max-w-xl flex-col gap-6'>
      <div className='space-y-2'>
        <h1 className='text-2xl font-semibold'>{t('shared.unsubscribeEmail.action')}</h1>
        <p className='text-muted-foreground'>{t('shared.unsubscribeEmail.body')}</p>
      </div>
      <UnsubscribeForm token={token} />
    </div>
  )
}
