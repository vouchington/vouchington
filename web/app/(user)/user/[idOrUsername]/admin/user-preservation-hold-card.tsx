'use client'

import { useEffect, useEffectEvent, useId, useState, useTransition, type SubmitEvent } from 'react'
import { useRouter } from 'next/navigation'
import { LockKeyhole, LockKeyholeOpen } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  listUserPreservationHolds,
  placeUserPreservationHold,
  releaseUserPreservationHold,
} from '@/lib/api/client/preservation-holds'
import { useTranslations } from '@/lib/i18n/use-translations'
import type { UserPreservationHold } from '@/types/api-responses'
import { UserPreservationHoldHistory } from './user-preservation-hold-history'

type HoldsState =
  | { status: 'loading' | 'error' }
  | { status: 'loaded'; holds: UserPreservationHold[] }

export function UserPreservationHoldCard({
  userId,
  isAccountDeleted = false,
}: {
  userId: string
  isAccountDeleted?: boolean
}) {
  const t = useTranslations()
  const router = useRouter()
  const referenceId = useId()
  const [state, setState] = useState<HoldsState>({ status: 'loading' })
  const [loadedAccount, setLoadedAccount] = useState<{
    userId: string
    deletedAt: string | null
  } | null>(null)
  const [reference, setReference] = useState('')
  const [isBusy, setIsBusy] = useState(false)
  const [isRefreshing, startRefresh] = useTransition()

  const loadFailureMessage = useEffectEvent(() =>
    t('extracted.admin.userPreservationHoldCard.failedToLoadPreservationHolds_946c1dfa'),
  )

  useEffect(() => {
    let cancelled = false
    listUserPreservationHolds(userId)
      .then(data => {
        if (cancelled) return
        setLoadedAccount({ userId, deletedAt: data.account_deleted_at })
        setState({ status: 'loaded', holds: data.holds })
        if (data.account_deleted_at && !isAccountDeleted) startRefresh(() => router.refresh())
      })
      .catch((err: unknown) => {
        if (cancelled) return
        setState({ status: 'error' })
        toast.error(err instanceof Error ? err.message : loadFailureMessage())
      })
    return () => {
      cancelled = true
    }
  }, [userId, isAccountDeleted, router])

  const holds = state.status === 'loaded' ? state.holds : []
  const accountIsDeleted =
    isAccountDeleted || (loadedAccount?.userId === userId && loadedAccount.deletedAt !== null)
  const openHold = holds.find(hold => hold.released_at === null)
  const history = holds.filter(hold => hold.released_at !== null)
  async function handlePlace(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault()
    const trimmed = reference.trim()
    if (!trimmed) return
    setIsBusy(true)
    try {
      const { account_deleted_at: deletedAt, hold } = await placeUserPreservationHold(userId, {
        reference: trimmed,
      })
      setLoadedAccount({ userId, deletedAt })
      setState({ status: 'loaded', holds: [hold, ...holds] })
      setReference('')
      toast.success(t('extracted.admin.userPreservationHoldCard.preservationHoldPlaced_e9e2c131'))
      if (deletedAt) startRefresh(() => router.refresh())
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('extracted.admin.userPreservationHoldCard.failedToPlacePreservationHold_516c14a6'),
      )
    } finally {
      setIsBusy(false)
    }
  }

  async function handleRelease() {
    setIsBusy(true)
    try {
      const { hold } = await releaseUserPreservationHold(userId)
      setState({ status: 'loaded', holds: holds.map(item => (item.id === hold.id ? hold : item)) })
      toast.success(t('extracted.admin.userPreservationHoldCard.preservationHoldReleased_1077a4b9'))
    } catch (err) {
      toast.error(
        err instanceof Error
          ? err.message
          : t('extracted.admin.userPreservationHoldCard.failedToReleasePreservationHold_e2e095b7'),
      )
    } finally {
      setIsBusy(false)
    }
  }
  return (
    <Card>
      <CardHeader>
        <div className='flex flex-wrap items-center justify-between gap-3'>
          <div>
            <CardTitle>
              {t('extracted.admin.userPreservationHoldCard.legalPreservationHold_407bcdf3')}
            </CardTitle>
            <CardDescription>
              {accountIsDeleted
                ? t('extracted.admin.userPreservationHoldCard.whileAHoldIsOpenFinalPurge_5bd30c73')
                : t(
                    'extracted.admin.userPreservationHoldCard.whileAHoldIsOpenThisAccount_b2f34b3a',
                  )}
            </CardDescription>
          </div>
          {state.status === 'loaded' && (
            <Badge variant={openHold ? 'destructive' : 'secondary'}>
              {openHold
                ? t('extracted.admin.userPreservationHoldCard.holdOpen_3ea8b361')
                : t('extracted.admin.userPreservationHoldCard.noHold_7b5e86ee')}
            </Badge>
          )}
        </div>
      </CardHeader>
      <CardContent className='flex flex-col gap-4'>
        {state.status === 'loading' && (
          <p className='text-sm text-muted-foreground'>
            {t('extracted.admin.userPreservationHoldCard.loadingPreservationHolds_4ef258f9')}
          </p>
        )}
        {state.status === 'error' && (
          <p className='text-sm text-muted-foreground'>
            {t('extracted.admin.userPreservationHoldCard.failedToLoadPreservationHolds_946c1dfa')}
          </p>
        )}
        {state.status === 'loaded' && openHold && (
          <div className='flex flex-col gap-3'>
            <p className='break-words text-sm font-medium'>{openHold.reference}</p>
            <Button
              data-pw='user-preservation-hold-card-release-hold'
              type='button'
              variant='outline'
              className='self-start'
              disabled={isBusy || isRefreshing}
              onClick={handleRelease}
            >
              <LockKeyholeOpen data-icon='inline-start' />
              {t('extracted.admin.userPreservationHoldCard.releaseHold_6efa4f01')}
            </Button>
          </div>
        )}
        {state.status === 'loaded' && !openHold && (
          <form
            className='flex max-w-2xl flex-col gap-3'
            onSubmit={handlePlace}
          >
            <div className='flex flex-col gap-2'>
              <Label htmlFor={referenceId}>
                {t('extracted.admin.userPreservationHoldCard.matterReference_3b6014e2')}
              </Label>
              <Input
                id={referenceId}
                value={reference}
                onChange={event => setReference(event.target.value)}
                maxLength={500}
                autoComplete='off'
                disabled={isBusy || isRefreshing}
              />
            </div>
            <Button
              data-pw='user-preservation-hold-card-place-hold'
              type='submit'
              variant='destructive'
              className='self-start'
              disabled={isBusy || isRefreshing || !reference.trim()}
            >
              <LockKeyhole data-icon='inline-start' />
              {t('extracted.admin.userPreservationHoldCard.placeHold_22ce9e8b')}
            </Button>
          </form>
        )}
        <UserPreservationHoldHistory holds={history} />
      </CardContent>
    </Card>
  )
}
