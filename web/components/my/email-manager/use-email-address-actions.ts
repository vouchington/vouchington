import { useState } from 'react'
import { deleteMyEmailAddress, setPrimaryMyEmailAddress } from '@/lib/api/client'
import { useTranslations } from '@/lib/i18n/use-translations'
import onError, { onSuccess } from '@/lib/on-error'
import type { useFreshAuthentication } from '../use-fresh-authentication'
import type { useEmailAddressPagination } from './use-email-address-pagination'

type Options = Pick<ReturnType<typeof useFreshAuthentication>, 'requestAuthentication'> &
  Pick<ReturnType<typeof useEmailAddressPagination>, 'resetToFirstPage' | 'removeEmail'>

/** Removes an address or makes it the primary one. `actingOn` is the address being changed. */
export function useEmailAddressActions({
  requestAuthentication,
  resetToFirstPage,
  removeEmail,
}: Options) {
  const t = useTranslations()
  const [actingOn, setActingOn] = useState<string | null>(null)

  async function handleSetPrimary(emailAddress: string) {
    const reAuthToken = await requestAuthentication()
    if (!reAuthToken) return
    setActingOn(emailAddress)
    try {
      const data = await setPrimaryMyEmailAddress(emailAddress, reAuthToken)
      resetToFirstPage?.(data)
      onSuccess(t('extracted.my.emailManager.primaryEmailUpdated_9a61888f'))
    } catch (err) {
      onError(err, {
        fallback: t('extracted.my.emailManager.failedToUpdatePrimaryEmail_a080bb12'),
        tags: { form: 'my-email-add' },
      })
    } finally {
      setActingOn(null)
    }
  }

  async function handleRemove(emailAddress: string) {
    const reAuthToken = await requestAuthentication()
    if (!reAuthToken) return
    setActingOn(emailAddress)
    try {
      await deleteMyEmailAddress(emailAddress, reAuthToken)
      removeEmail(emailAddress)
      onSuccess(t('extracted.my.emailManager.emailRemoved_89fcd2a8'))
    } catch (err) {
      onError(err, {
        fallback: t('extracted.my.emailManager.failedToRemoveEmailAddress_f0b3111b'),
        tags: { form: 'my-email-add' },
      })
    } finally {
      setActingOn(null)
    }
  }

  return { actingOn, handleRemove, handleSetPrimary }
}
