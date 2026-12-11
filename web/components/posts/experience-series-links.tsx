import Link from 'next/link'
import { getCanonicalPostPath } from '@/lib/post-helpers'
import type { ExperienceSeriesMember } from '@voucha/types/entities/experience'

export function ExperienceSeriesLinks({
  label,
  untitled,
  members,
  currentPostId,
}: {
  label: string
  untitled: string
  members: ExperienceSeriesMember[]
  currentPostId?: string
}) {
  if (members.length === 0 || members.every(member => member.id === currentPostId)) return null
  return (
    <section
      aria-label={label}
      className='space-y-1 text-sm'
    >
      <h2 className='font-medium'>{label}</h2>
      <ul className='space-y-1'>
        {members.map(member => (
          <li key={member.id}>
            {member.id === currentPostId ? (
              <span
                aria-current='true'
                lang=''
                dir='auto'
              >
                {member.title || untitled}
              </span>
            ) : (
              <Link
                className='underline underline-offset-2'
                href={getCanonicalPostPath({ ...member, post_type: 'experience' })}
                lang=''
                dir='auto'
              >
                {member.title || untitled}
              </Link>
            )}
          </li>
        ))}
      </ul>
    </section>
  )
}
