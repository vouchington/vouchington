import Link from 'next/link'
import { createUserPathname } from '@/lib/links/entity-href'
import { useTranslations } from '@/lib/i18n/use-translations'

export function ModmailProfileLabel({
  userId,
  username,
  deleted,
  formatName,
  subject = false,
}: {
  userId: string
  username: string | null
  deleted: boolean
  formatName: (name: string) => string
  subject?: boolean
}) {
  const t = useTranslations()
  if (deleted) return formatName(t('shared.user.deletedUser'))
  const name = username ?? t('extracted.threadid.modmailThreadClient.member_7c968fb7')
  return (
    <Link
      href={createUserPathname(username ?? userId)}
      className='relative z-10 hover:underline'
    >
      {subject && !username ? name : formatName(name)}
    </Link>
  )
}
